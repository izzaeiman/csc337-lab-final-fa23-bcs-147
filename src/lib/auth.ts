import "server-only";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { ApiError, callApi } from "./api-client";
import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";
import { requestLogger } from "./logger";
import type { Role } from "./types";

interface LoginResponse {
  accessToken: string;
  user: { id: number; username: string; name: string; role: Role };
}

export const authOptions: NextAuthOptions = {
  // The API's token lasts 8 hours, so the session must not outlive it.
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Campus account",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const correlationId = resolveCorrelationId(request.headers?.[CORRELATION_HEADER]);
        const log = requestLogger(correlationId);
        const username = credentials?.username?.trim();
        const password = credentials?.password;
        if (!username || !password) return null;

        try {
          const { accessToken, user } = await callApi<LoginResponse>("/auth/login", {
            method: "POST",
            body: { username, password },
            correlationId,
          });
          log.info({ userId: user.id, role: user.role }, "login succeeded");
          return { id: String(user.id), name: user.name, role: user.role, accessToken };
        } catch (error) {
          if (error instanceof ApiError && error.status < 500) {
            log.warn({ status: error.status }, "login rejected");
            return null; // NextAuth reports this as "CredentialsSignin"
          }
          throw new Error("ApiUnavailable");
        }
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.accessToken = user.accessToken;
      }
      return token;
    },
    // The role goes into the session. The API's access token does not: it stays inside the
    // encrypted, http-only cookie, so no script in the browser can read it.
    session({ session, token }) {
      session.user = { ...session.user, id: token.sub ?? "", role: token.role };
      return session;
    },
  },
};
