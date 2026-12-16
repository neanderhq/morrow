"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { AccountAction } from "./family-account";

export function LogoutButton() {
  const router = useRouter();
  async function logout() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    router.replace("/login");
    router.refresh();
  }
  return <AccountAction onSelect={logout}><LogOut size={16} aria-hidden="true" /><span>Sign out</span></AccountAction>;
}
