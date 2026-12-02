/**
 * Session-level coordinator preventing multiple promotional / onboarding modals
 * (CallIntroBanner, CourseIntroBanner, InstallEureka auto-open, PageTutorial auto-tour)
 * from auto-popping back-to-back in the same browsing session.
 *
 * Manual user clicks (e.g. clicking "Panduan" or "Tambah ke layar utama") bypass this guard.
 */
const SESSION_KEY = "eureka:auto-modal-shown:v1";
let shownInMemory = false;

export function canAutoShowModal(): boolean {
  if (shownInMemory) return false;
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(SESSION_KEY) !== "1";
  } catch {
    return !shownInMemory;
  }
}

export function markAutoModalShown(): void {
  shownInMemory = true;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // In-memory guard remains active when sessionStorage is unavailable.
  }
}
