import { io } from "socket.io-client";
import { API_ROOT } from "./api";

export function connectStudentSocket(studentId, onNotification, onChanged) {
  if (!studentId || !API_ROOT) return null;
  const socket = io(API_ROOT, { auth: { token: localStorage.getItem("gradesense_token") }, forceNew: true });
  socket.on("notification:new", onNotification);
  if (onChanged) {
    socket.on("notification:changed", onChanged);
    socket.on("connect", onChanged);
  }
  return socket;
}
