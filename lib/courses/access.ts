import { requireAuth } from "@/lib/assistant/auth";
/** Curated courses are open to all signed-in learners; personal AI course creation enforces Pro separately. */
export function requireCourseAccess(header: string | null) {
  return requireAuth(header);
}
