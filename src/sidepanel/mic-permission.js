const button = document.getElementById("allow");
const status = document.getElementById("status");

button.addEventListener("click", async () => {
  button.disabled = true;
  status.textContent = "Waiting for Chrome's microphone permission…";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    status.textContent = "Microphone allowed. Return to Sahayak's side panel and tap the mic.";
    button.textContent = "Permission granted";
  } catch (error) {
    status.textContent = error?.name === "NotAllowedError"
      ? "Permission was denied. Change the microphone setting for Sahayak in Chrome site settings and try again."
      : `Could not access the microphone: ${error?.message || "unknown error"}`;
    button.disabled = false;
  }
});
