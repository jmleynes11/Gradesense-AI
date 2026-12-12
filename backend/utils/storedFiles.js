const path = require("node:path");
const { unlink } = require("node:fs/promises");

const profilePhotoDirectory = path.resolve(__dirname, "../uploads/profile-photos");
const reportDirectories = ["../private/reports", "../uploads/reports"].map((dir) => path.resolve(__dirname, dir));
const profilePhotoPrefix = "/uploads/profile-photos/";

function profilePhotoPath(url) {
  if (typeof url !== "string" || !url.startsWith(profilePhotoPrefix)) return null;
  const name = url.slice(profilePhotoPrefix.length);
  return /^[a-z0-9._-]+\.(png|jpe?g|webp)$/i.test(name) ? path.join(profilePhotoDirectory, name) : null;
}

function reportFilePath(value) {
  if (typeof value !== "string" || !value) return null;
  const file = path.resolve(value);
  return reportDirectories.includes(path.dirname(file)) && /\.(pdf|xlsx)$/i.test(file) ? file : null;
}

async function removeStoredFile(file) {
  if (!file) return;
  try {
    await unlink(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

module.exports = { profilePhotoPath, reportFilePath, removeStoredFile };
