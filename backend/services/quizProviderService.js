const groq = require("./groqService");
const openai = require("./openaiService");
const { setTimeout: delay } = require("node:timers/promises");
const { aiError, getQuizConfig, providerIdentifier, throwIfCancelled, withSignal } = require("./aiRequestPolicy");

function classifyFailure(error) {
  const code = error.code || error.error?.code || "";
  const status = error.status;
  if (["AI_REQUEST_CANCELLED", "AI_TOTAL_TIMEOUT"].includes(code) || error.name === "APIUserAbortError" || error.name === "AbortError") return "cancelled";
  if (/content_policy|content_filter|moderation|refusal|safety/i.test(code)
    || /content[ _-]policy|content[ _-]filter|content moderation|safety policy|safety system/i.test(error.message || "")) return "policy";
  if ([401, 403].includes(status)) return "authentication";
  if (["insufficient_quota", "credit_balance_exhausted", "billing_hard_limit_reached", "organization_usage_limit_exceeded", "OPENAI_QUOTA_EXHAUSTED"].includes(code)
    || status === 402 || (error.type || error.error?.type) === "insufficient_quota") return "quota";
  // Groq uses this specific 400 code for generated JSON validation failure.
  // It is an output failure; other 400 responses remain non-recoverable.
  if (status === 400 && code === "json_validate_failed") return "invalid_response";
  if (status === 413 && code === "rate_limit_exceeded") return "token_budget";
  if (/API_KEY_MISSING|CONFIGURATION|model_not_found|MODEL_UNAVAILABLE/.test(code) || [400, 404, 422].includes(status)) return "configuration_or_request";
  if (code === "INVALID_AI_RESPONSE" || code === "json_validate_failed") return "invalid_response";
  if (error.name === "APIConnectionTimeoutError" || ["AI_PROVIDER_TIMEOUT", "ETIMEDOUT"].includes(code)) return "timeout";
  if (error.name === "APIConnectionError" || ["ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT"].includes(code) || ["ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT"].includes(error.cause?.code)) return "network";
  if (status === 429) return "rate_limit";
  if ([500, 502, 503, 504].includes(status)) return "server";
  return "other";
}

function retryAfterMs(error) {
  const headers = error.headers || error.response?.headers;
  const value = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  if (value === undefined || value === null) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

function log(event, context, details = {}) {
  console.info("[Quiz AI provider]", { event, requestId: context.requestId, ...details });
}

function logFailure(error, provider, model, context, attemptStartedAt, requestId) {
  // Provider messages, stack strings, bodies and arbitrary parameters can echo secrets or lesson text.
  log("provider_failed", context, {
    provider, model: providerIdentifier(model), category: classifyFailure(error), status: error.status,
    code: providerIdentifier(error.code || error.error?.code), errorType: providerIdentifier(error.name),
    causeCode: providerIdentifier(error.cause?.code),
    providerRequestId: providerIdentifier(requestId || error.request_id || error.headers?.get?.("x-groq-request-id")),
    providerErrorType: providerIdentifier(error.type || error.error?.type),
    validation: error.validation,
    validationIssues: error.validation?.issues?.map((issue) => `${issue.path}: ${issue.rule}`).join("; "),
    elapsedMs: Date.now() - attemptStartedAt,
  });
}

function buildRecoveryRequest(payload, repair, extraMc) {
  const { missingCounts, questions } = repair;
  const data = JSON.parse(payload.messages[1].content);
  const questionCounts = { ...missingCounts };
  const missingTotal = Object.values(missingCounts).reduce((sum, count) => sum + count, 0);
  questionCounts.multiple_choice += missingCounts.multiple_choice ? Math.min(extraMc, 50 - missingTotal) : 0;
  const requestedQuestions = Object.values(questionCounts).reduce((sum, count) => sum + count, 0);
  const request = {
    ...payload,
    max_completion_tokens: Math.min(payload.max_completion_tokens, Math.max(1200, requestedQuestions * 160 + missingCounts.essay * 200)),
    messages: [payload.messages[0], { role: "user", content: JSON.stringify({
      ...data,
      requestedQuestionCounts: questionCounts,
      existingQuestionTexts: questions.map((question) => question.text),
      existingMultipleChoiceSets: questions.filter((question) => question.type === "multiple_choice").map((question) => question.choices),
    }) }, { role: "user", content: "Generate only the requested replacement questions. Check each new text and four-choice set against the existing questions and the other new questions. For multiple choice, ask about a different concrete detail in each question. Use a short verbatim phrase from the lesson as the correct answer, and three question-specific plausible wrong alternatives of the same form. Avoid reusing the same four terms in any order. Quote sourceEvidence from lessonText for every question, including essays." }],
  };
  return { request, context: { quizRepair: repair, questionCounts, requestedQuestions } };
}

async function generateValidatedQuiz(completionRequest, validateResponse, context = {}) {
  const config = getQuizConfig();
  const payload = { ...completionRequest, max_completion_tokens: Math.min(config.maxOutputTokens, completionRequest.max_completion_tokens) };
  const startedAt = Date.now();
  const deadline = startedAt + config.totalTimeoutMs;
  const operation = new AbortController();
  const cancel = () => operation.abort(context.signal.reason || aiError("AI_REQUEST_CANCELLED", 499));
  context.signal?.addEventListener("abort", cancel, { once: true });
  if (context.signal?.aborted) cancel();
  const timer = setTimeout(() => operation.abort(aiError("AI_TOTAL_TIMEOUT", 504)), config.totalTimeoutMs);
  const usage = { prompt: 0, completion: 0, total: 0 };
  let primaryFailure;
  let bestRepair;
  let finalProvider;
  let usageIncomplete = false;
  log("primary_selected", context, { provider: "groq", model: providerIdentifier(groq.getModel()) });
  log("lesson_payload_prepared", context, {
    lessonTokens: context.lessonTokens, requestedQuestions: context.requestedQuestions,
    payloadCharacters: payload.messages?.reduce((total, message) => total + String(message.content || "").length, 0),
    outputTokenLimit: payload.max_completion_tokens,
  });

  async function attempt(provider, request, recovery = {}, attemptDeadline = deadline) {
    throwIfCancelled(operation.signal);
    const service = provider === "groq" ? groq : openai;
    const model = service.getModel();
    const attemptStartedAt = Date.now();
    const providerTimeoutMs = provider === "groq" ? config.requestTimeoutMs : config.openAiTimeoutMs;
    const timeoutMs = Math.min(providerTimeoutMs, attemptDeadline - attemptStartedAt);
    if (timeoutMs <= 0) throw aiError(attemptDeadline === deadline ? "AI_TOTAL_TIMEOUT" : "AI_PROVIDER_TIMEOUT", 504);
    const call = new AbortController();
    let providerRequestId;
    const abort = () => call.abort(operation.signal.reason);
    operation.signal.addEventListener("abort", abort, { once: true });
    const callTimer = setTimeout(() => call.abort(aiError("AI_PROVIDER_TIMEOUT", 504)), timeoutMs);
    try {
      log("provider_started", context, { provider, model: providerIdentifier(model), timeoutMs, requestedQuestions: recovery.requestedQuestions ?? context.requestedQuestions });
      const response = await withSignal(() => service.createCompletion({ ...request, model }, {
        ...context, ...recovery, signal: call.signal, timeoutMs, singleAttempt: true, quizGeneration: true,
      }), call.signal);
      providerRequestId = response._request_id;
      usage.prompt += response.usage?.prompt_tokens || 0;
      usage.completion += response.usage?.completion_tokens || 0;
      usage.total += response.usage?.total_tokens || 0;
      usageIncomplete ||= response.usageUnavailable === true;
      let candidate = response;
      if (recovery.quizRepair) {
        const choice = response.choices?.[0];
        // Refusals and truncated output must still reach the normal validator.
        if (choice?.finish_reason === "stop" && !choice.message?.refusal) {
          let parsed;
          try { parsed = JSON.parse(choice.message.content); } catch {}
          if (Array.isArray(parsed?.questions)) {
            candidate = { ...response, choices: [{ ...choice, message: { ...choice.message,
              content: JSON.stringify({ questions: [...recovery.quizRepair.questions, ...parsed.questions] }),
            } }] };
          }
        }
      }
      const result = validateResponse(candidate);
      if (Date.now() >= deadline) throw aiError("AI_TOTAL_TIMEOUT", 504);
      if (Date.now() >= attemptDeadline) throw aiError("AI_PROVIDER_TIMEOUT", 504);
      throwIfCancelled(operation.signal);
      log("provider_succeeded", context, { provider, model: providerIdentifier(model), providerRequestId: providerIdentifier(providerRequestId), elapsedMs: Date.now() - attemptStartedAt, tokenUsage: response.usage });
      finalProvider = provider;
      return { ...result, tokenUsage: usage, aiStatus: `${provider}_generated` };
    } catch (error) {
      // Signal reason distinguishes caller cancellation from a recoverable provider timeout.
      const failure = call.signal.aborted ? call.signal.reason : error;
      logFailure(failure, provider, model, context, attemptStartedAt, providerRequestId);
      throw failure;
    } finally {
      clearTimeout(callTimer);
      operation.signal.removeEventListener("abort", abort);
    }
  }

  try {
    let request = payload;
    let recovery = {};
    for (let index = 0; index < 2; index += 1) {
      try {
        return await attempt("groq", request, recovery);
      } catch (error) {
        throwIfCancelled(operation.signal);
        if (Date.now() >= deadline) throw aiError("AI_TOTAL_TIMEOUT", 504);
        const category = classifyFailure(error);
        if (!["rate_limit", "quota", "server", "timeout", "network", "invalid_response"].includes(category)) throw error;
        primaryFailure = error;
        if (error.quizRepair && error.quizRepair.questions.length > (bestRepair?.questions.length || 0)) {
          bestRepair = error.quizRepair;
        }
        const delayMs = retryAfterMs(error) ?? config.retryDelayMs;
        // Reserve one complete OpenAI attempt. Rate limits/timeouts switch immediately.
        const canRetry = index === 0 && ["server", "network", "invalid_response"].includes(category)
          && delayMs <= config.maxRetryDelayMs
          && deadline - Date.now() > delayMs + config.requestTimeoutMs + config.openAiTimeoutMs;
        if (!canRetry) break;
        log("groq_retry", context, { category, delayMs });
        await withSignal(() => delay(delayMs, undefined, { signal: operation.signal }), operation.signal);
        if (category === "invalid_response") {
          if (error.quizRepair) {
            const partial = buildRecoveryRequest(payload, bestRepair, config.recoveryExtraMc);
            request = partial.request;
            recovery = partial.context;
            log("groq_partial_recovery", context, { retainedQuestions: bestRepair.questions.length, missingCounts: bestRepair.missingCounts,
              extraMcCandidates: recovery.questionCounts.multiple_choice - bestRepair.missingCounts.multiple_choice });
            continue;
          }
          // One output-mode recovery stays within the two-attempt Groq limit.
          // Never use this for unsupported parameters, auth, or policy failures.
          if (error.status === 400 && (error.code || error.error?.code) === "json_validate_failed") {
            recovery = { groqOutputMode: "json_object" };
            log("groq_output_mode_recovery", context, { outputMode: "json_object" });
          }
          request = { ...payload, messages: [...payload.messages, {
            role: "user", content: "Return complete valid JSON matching the required quiz fields and exact requested counts. Use only lesson-supported facts."
              + (recovery.groqOutputMode ? " Return questions as a JSON array. Do not use named slots. Use correctAnswer and an array of exactly three distractors for multiple_choice; answerKey strings for objective types; suggestedAnswer and rubric.keyPoints plus numeric weights for essays." : "")
              + (error.validation ? ` Correct these validation failures: ${JSON.stringify(error.validation)}.` : ""),
          }] };
        }
      }
    }
    throwIfCancelled(operation.signal);
    if (Date.now() >= deadline) throw aiError("AI_TOTAL_TIMEOUT", 504);
    log("fallback_activated", context, { provider: "openai", category: classifyFailure(primaryFailure),
      retainedQuestions: bestRepair?.questions.length || 0, missingCounts: bestRepair?.missingCounts });
    const fallbackDeadline = Math.min(deadline, Date.now() + config.openAiTimeoutMs);
    try {
      const partial = bestRepair && buildRecoveryRequest(payload, bestRepair, config.recoveryExtraMc);
      try {
        return await attempt("openai", partial?.request || payload, partial?.context, fallbackDeadline);
      } catch (error) {
        if (classifyFailure(error) !== "invalid_response" || Date.now() >= fallbackDeadline) throw error;
        const repair = (error.quizRepair?.questions.length || 0) > (bestRepair?.questions.length || 0) ? error.quizRepair : bestRepair;
        if (!repair) throw error;
        bestRepair = repair;
        const recovery = buildRecoveryRequest(payload, repair, config.recoveryExtraMc);
        log("openai_partial_recovery", context, { retainedQuestions: repair.questions.length, missingCounts: repair.missingCounts });
        return await attempt("openai", recovery.request, recovery.context, fallbackDeadline);
      }
    } catch (error) {
      throwIfCancelled(operation.signal);
      const category = classifyFailure(error);
      const codes = {
        quota: "AI_FALLBACK_QUOTA_EXHAUSTED",
        authentication: "AI_FALLBACK_CONFIGURATION_INVALID",
        configuration_or_request: "AI_FALLBACK_CONFIGURATION_INVALID",
        rate_limit: "AI_FALLBACK_RATE_LIMITED",
        timeout: "AI_PROVIDER_TIMEOUT",
        policy: "AI_CONTENT_POLICY",
      };
      const incomplete = category === "invalid_response"
        && (bestRepair || error.validation?.stage === "question_integrity" || error.validation?.receivedCount > 0);
      const failure = incomplete
        ? aiError("AI_QUIZ_INCOMPLETE", 502)
        : aiError(codes[category] || "AI_PROVIDERS_FAILED", category === "timeout" ? 504 : category === "policy" ? 422 : 503);
      failure.cause = new AggregateError([primaryFailure, error], "Both quiz providers failed");
      throw failure;
    }
  } finally {
    clearTimeout(timer);
    context.signal?.removeEventListener("abort", cancel);
    log("operation_finished", context, { finalProvider: finalProvider || null, elapsedMs: Date.now() - startedAt, tokenUsage: usage, usageIncomplete });
  }
}

module.exports = { generateValidatedQuiz, classifyFailure, retryAfterMs };
