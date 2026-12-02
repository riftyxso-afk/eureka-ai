/**
 * Auth routes: OTP request & verify (synchronously mounted)
 */
import { Hono } from "hono";
import { mountNextRoutes } from "../utils/honoAdapter";
import * as authOtp from "../../../app/api/auth/otp/route";

let cachedApp: Hono | null = null;

export function getAuthRoutes(): Hono {
  if (!cachedApp) {
    cachedApp = new Hono();
    mountNextRoutes(cachedApp as any, "/api/auth/otp", authOtp);
  }
  return cachedApp;
}
