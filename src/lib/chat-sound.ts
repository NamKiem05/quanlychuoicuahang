/**
 * New chat message sound (public/sounds/tinnhan.mp3), shared by the store chat widget and the
 * admin chat notifications. Browser only.
 *
 * Browsers block audio until the page gets a click or key press, and Safari also wants the
 * element itself played once inside that gesture. armChatSound() does that silently on the
 * first interaction; before it, playChatSound() fails quietly and the visual notice still shows.
 */
const CHAT_SOUND_URL = "/sounds/tinnhan.mp3";

let audio: HTMLAudioElement | null = null;
let unlocked = false;

function chatAudio() {
  if (!audio) {
    audio = new Audio(CHAT_SOUND_URL);
    audio.preload = "auto";
  }
  return audio;
}

/** Unlocks the sound on the first click or key press. Returns a cleanup for useEffect. */
export function armChatSound() {
  if (typeof window === "undefined" || unlocked) return () => {};
  const options = { capture: true } as const;
  const remove = () => {
    document.removeEventListener("pointerdown", unlock, options);
    document.removeEventListener("keydown", unlock, options);
  };
  function unlock() {
    remove();
    if (unlocked) return;
    unlocked = true;
    const sound = chatAudio();
    sound.muted = true;
    void sound.play()
      .then(() => { sound.pause(); sound.currentTime = 0; })
      .catch(() => { unlocked = false; })
      .finally(() => { sound.muted = false; });
  }
  document.addEventListener("pointerdown", unlock, options);
  document.addEventListener("keydown", unlock, options);
  return remove;
}

/** Plays the message sound from the start; a blocked play never breaks the notification. */
export function playChatSound() {
  if (typeof window === "undefined") return;
  const sound = chatAudio();
  sound.currentTime = 0;
  void sound.play().catch(() => undefined);
}
