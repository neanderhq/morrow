"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Copy, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLinks, authSubmitClass } from "./auth-frame";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";

type MessageState = { type: "error" | "success"; text: string } | null;

function Message({ value, focusMessage = false }: { value: MessageState; focusMessage?: boolean }) {
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (focusMessage && value) message.current?.focus();
  }, [focusMessage, value]);
  if (!value) return null;
  const Icon = value.type === "error" ? AlertCircle : CheckCircle2;
  return <p ref={message} tabIndex={focusMessage ? -1 : undefined} role={value.type === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${value.type === "error" ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-success/30 bg-success/5 text-success"}`}><Icon className="mt-0.5 size-4 shrink-0" />{value.text}</p>;
}

function Field({ id, label, type = "text", autoComplete, required = true }: { id: string; label: string; type?: string; autoComplete?: string; required?: boolean }) {
  return <div className="grid gap-2"><Label htmlFor={id}>{label}</Label><Input id={id} name={id} type={type} autoComplete={autoComplete} required={required} /></div>;
}

export function SetupForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<MessageState>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const url = new URL(location.href);
    const linkCode = url.searchParams.get("oobCode");
    if (!linkCode) return;
    history.replaceState(null, "", url.pathname);
    queueMicrotask(() => setCode(linkCode));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setMessage(null);
    try {
      const body = code ? { ...fields, code } : { action: "send-link", email: fields.email };
      const response = await fetch("/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage({ type: "error", text: result.error ?? "Setup could not be completed." });
        return;
      }
      if (code) {
        router.push("/login?setup=complete");
      } else {
        setMessage({ type: "success", text: "If this is the publisher’s email, you’ll receive a sign-in link." });
      }
    } catch {
      setMessage({ type: "error", text: "The workspace could not be reached. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return <form ref={form} method="post" onSubmit={submit} className="grid gap-5">
    {code && <Field id="workspaceName" label="Company or workspace name" autoComplete="organization" />}
    <div className={code ? "grid gap-4 sm:grid-cols-2" : "grid gap-2"}>
      {code && <Field id="name" label="Your name" autoComplete="name" />}
      <Field id="email" label="Work email" type="email" autoComplete="email" />
    </div>
    {code && <div className="grid gap-2"><Label htmlFor="password">Password</Label><Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} aria-describedby="setup-password-hint" required /><p id="setup-password-hint" className="text-xs text-muted-foreground">Use at least 12 characters.</p></div>}
    <Message value={message} focusMessage />
    <Button type="submit" disabled={busy} className={authSubmitClass}>{busy && <LoaderCircle className="animate-spin" />}{code ? "Create workspace" : "Send sign-in link"}</Button>
    {code && <AuthLinks inForm><Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => {
      setCode("");
      setMessage(null);
      form.current?.querySelector<HTMLInputElement>("#email")?.focus();
    }}>Request a new sign-in link</Button></AuthLinks>}
  </form>;
}

export function LoginForm() {
  const router = useRouter();
  const [message, setMessage] = useState<MessageState>(null);
  const [busy, setBusy] = useState(false);
  const [setupComplete, setSetupComplete] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get("setup") !== "complete") return;
    url.searchParams.delete("setup");
    history.replaceState(null, "", url);
    queueMicrotask(() => setSetupComplete(true));
  }, []);
  useEffect(() => {
    if (setupComplete) form.current?.querySelector<HTMLInputElement>("#email")?.focus();
  }, [setupComplete]);

  async function submit(formData: FormData) {
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(formData)) });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) return setMessage({ type: "error", text: result.message ?? "Incorrect email or password." });
    router.push("/dashboard");
    router.refresh();
  }

  return <form ref={form} action={submit} className="grid gap-5">
    {setupComplete && <Message value={{ type: "success", text: "Workspace created. Sign in with your new Admin account." }} />}
    <Field id="email" label="Email address" type="email" autoComplete="email" />
    <div className="relative"><Field id="password" label="Password" type="password" autoComplete="current-password" /><Link href="/forgot-password" className="absolute right-0 top-0 text-xs font-medium leading-4 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline">Forgot password?</Link></div>
    <Message value={message} />
    <Button type="submit" disabled={busy} className={authSubmitClass}>{busy && <LoaderCircle className="animate-spin" />}Sign in</Button>
  </form>;
}

export function ForgotPasswordForm() {
  const [message, setMessage] = useState<MessageState>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const result = await response.json().catch(() => ({}));
      setMessage(response.ok
        ? { type: "success", text: `If ${email} belongs to an account, a link is on its way. It works once and for one hour. Look in your spam folder too.` }
        : { type: "error", text: result.message ?? "The link could not be sent. Try again." });
    } catch {
      setMessage({ type: "error", text: "The workspace could not be reached. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return <form method="post" onSubmit={submit} className="grid gap-5">
    <Field id="email" label="Email address" type="email" autoComplete="username" />
    <Message value={message} focusMessage />
    <Button type="submit" disabled={busy} className={authSubmitClass}>{busy && <LoaderCircle className="animate-spin" />}{message?.type === "success" ? "Send again" : "Send link"}</Button>
  </form>;
}

export function InviteAcceptForm({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<MessageState>(null);
  const [busy, setBusy] = useState(false);

  async function submit(formData: FormData) {
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/invitations/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, name: formData.get("name"), password: formData.get("password") }) });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) return setMessage({ type: "error", text: result.error ?? "This invitation could not be accepted." });
    setMessage({ type: "success", text: result.message });
    setTimeout(() => router.push("/login"), 900);
  }

  return <form action={submit} className="grid gap-5"><div className="grid gap-2"><Label htmlFor="invited-email">Email address</Label><Input id="invited-email" value={email} readOnly /></div><Field id="name" label="Your name" autoComplete="name" /><div className="grid gap-2"><Label htmlFor="password">Create password</Label><Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /><p className="text-xs text-muted-foreground">At least 12 characters.</p></div><Message value={message} /><Button type="submit" disabled={busy} className={authSubmitClass}>{busy && <LoaderCircle className="animate-spin" />}Accept invitation</Button></form>;
}

export function ResetPasswordForm({ token }: { token?: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<MessageState>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (!token) return setMessage({ type: "error", text: "This link is not complete. Request a new one." });
    if (password !== form.get("confirm")) return setMessage({ type: "error", text: "The passwords do not match." });
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/reset-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, newPassword: password }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) setMessage({ type: "error", text: result.message ?? "This link was used already or is too old. Request a new one." });
      else if (result.signedIn) {
        router.push("/dashboard");
        router.refresh();
        return;
      } else setSaved(true);
    } catch {
      setMessage({ type: "error", text: "The password could not be saved. Check your connection and try again." });
    }
    setBusy(false);
  }

  if (saved) return <div className="grid gap-5"><Message value={{ type: "success", text: "Your new password is saved. Sign in with it." }} /><Button asChild className={authSubmitClass}><Link href="/login">Sign in</Link></Button></div>;
  return <form method="post" onSubmit={submit} className="grid gap-5">
    <div className="grid gap-2"><Label htmlFor="password">New password</Label><Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} aria-describedby="reset-hint" required /><p id="reset-hint" className="text-xs text-muted-foreground">Use at least 12 characters.</p></div>
    <div className="grid gap-2"><Label htmlFor="confirm">Repeat the new password</Label><Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>
    <Message value={message} />
    <Button type="submit" disabled={busy} className={authSubmitClass}>{busy && <LoaderCircle className="animate-spin" />}Save password</Button>
  </form>;
}

export function ProfileEditor({ initialName, email, role }: { initialName: string; email: string; role: string }) {
  const [name, setName] = useState(initialName);
  const [message, setMessage] = useState<MessageState>(null);
  const [busy, setBusy] = useState(false);
  async function submit(formData: FormData) {
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: formData.get("name") }) });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) return setMessage({ type: "error", text: result.error ?? "Profile could not be saved." });
    setName(result.name);
    setMessage({ type: "success", text: "Profile saved." });
  }
  return <form action={submit} className="grid gap-5"><div className="grid gap-2"><Label htmlFor="email">Email</Label><Input id="email" value={email} readOnly /></div><div className="grid gap-2"><Label htmlFor="role">Workspace role</Label><Input id="role" value={role.replaceAll("_", " ")} readOnly className="capitalize" /></div><div className="grid gap-2"><Label htmlFor="name">Your name</Label><Input id="name" name="name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} required /></div><Message value={message} /><Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}Save profile</Button></form>;
}

export function LinkResult({ url, title, note }: { url: string; title: string; note: string }) {
  const [copyFeedback, setCopyFeedback] = useState<boolean | null>(null);
  async function copyLink() {
    setCopyFeedback(await copyTextToClipboard(url));
  }
  return <Card className="border-primary/30 bg-primary/5"><CardHeader className="pb-3"><div className="flex items-center justify-between gap-2"><CardTitle className="text-base">{title}</CardTitle><Badge variant="secondary">One-time link</Badge></div><CardDescription>{note}</CardDescription></CardHeader><CardContent className="grid gap-3"><Input value={url} readOnly aria-label={title} onFocus={(event) => event.currentTarget.select()} /><Button type="button" variant="outline" onClick={() => void copyLink()}><Copy />{copyFeedback ? "Copied" : "Copy link"}</Button>{copyFeedback !== null && <p role={copyFeedback ? "status" : "alert"} className={`text-sm ${copyFeedback ? "text-success" : "text-destructive"}`}>{copyFeedback ? "Link copied." : "Copy was blocked. Select the link above and copy it."}</p>}</CardContent></Card>;
}
