import { ref } from "vue";
import { api } from "./client";
export type Account = {
  id: string;
  username: string;
  displayName: string;
  role: string;
};
export const user = ref<Account>();
export const me = () => api<Account>("/auth/me");
export const setup = () => api<{ needsSetup: boolean }>("/auth/setup");
export const signIn = (
  register: boolean,
  username: string,
  password: string,
  displayName: string,
  email?: string,
) =>
  api<Account>(
    register ? "/auth/register" : "/auth/login",
    "POST",
    register
      ? { username, password, displayName, email }
      : { username, password },
  );
export const profile = (displayName: string, avatar?: string, email?: string) =>
  api<Account>("/auth/profile", "PUT", { displayName, avatar, email });
export const password = (currentPassword: string, password: string) =>
  api("/auth/password", "PUT", { currentPassword, password });
export const logout = () => api("/auth/logout", "POST");
