"use client";

import { Check, Copy, LoaderCircle, UserPlus, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useAsk } from "@/components/ask";
import { EmptyList } from "@/components/empty-list";
import { ListSearch, Pager, PersonCell, RowMenu, useListAddress } from "@/components/list-parts";
import { MultiSelect } from "@/components/multi-select";
import { clearToast, toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { send } from "@/lib/send";
import { roleChangeWarning } from "../server/confirmations";
import { roleHelp, roleLabels, staffRoles, type StaffRole } from "../server/policy";

type Person = { id: string; userId: string; name: string; email: string; role: StaffRole; active: boolean; bookedInterviews: number };
type Invite = { id: string; email: string; role: StaffRole; expiresAt: Date; expired: boolean; inviteUrl: string | null; sentAt: Date | null; emailStatus: string | null };
type LinkWindow = { title: string; text: string; url: string };
const pageSize = 25;
const day = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const problem = (error: unknown) => error instanceof Error ? error.message : "This could not be saved. Try again.";

/** Where an invitation stands, in one glance. */
function inviteState(invite: Invite) {
  if (invite.expired) return { tone: "warning", label: "Expired" } as const;
  if (invite.emailStatus === "failed") return { tone: "critical", label: "Email not sent" } as const;
  if (invite.sentAt) return { tone: "info", label: "Sent" } as const;
  return { tone: "neutral", label: "Share the link" } as const;
}

function RoleField({ value, onChange }: { value: StaffRole; onChange: (role: StaffRole) => void }) {
  return <div className="grid gap-2">
    <Label htmlFor="person-role">Role</Label>
    <Select value={value} onValueChange={(next) => onChange(next as StaffRole)}>
      <SelectTrigger id="person-role" className="w-full" aria-describedby="person-role-help"><SelectValue /></SelectTrigger>
      <SelectContent position="popper">{staffRoles.map((role) => <SelectItem key={role} value={role}>{roleLabels[role]}</SelectItem>)}</SelectContent>
    </Select>
    <p id="person-role-help" className="text-sm text-muted-foreground">{roleHelp[value]}</p>
  </div>;
}

/** A small window with one form. It stays open with everything typed until the change is saved. */
function FormWindow({ title, text, action, open, close, save, children }: {
  title: string; text?: string; action: string; open: boolean; close: () => void; save: (form: FormData) => Promise<unknown>; children: ReactNode;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try { await save(form); close(); } catch (failure) { setError(problem(failure)); } finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) { setError(""); close(); } }}>
    <DialogContent data-motion="dialog" {...(text ? {} : { "aria-describedby": undefined })} className="sm:max-w-md">
      <DialogHeader className="text-left"><DialogTitle>{title}</DialogTitle>{text && <DialogDescription>{text}</DialogDescription>}</DialogHeader>
      <form className="grid gap-4" onSubmit={submit}>
        {children}
        {error && <p ref={alert} tabIndex={-1} role="alert" className="text-sm text-destructive outline-none">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}{action}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function CopyWindow({ link, close }: { link: LinkWindow | null; close: () => void }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return <Dialog open={link !== null} onOpenChange={(next) => { if (!next) { setCopied(null); close(); } }}>
    {link && <DialogContent data-motion="dialog" className="sm:max-w-md">
      <DialogHeader className="text-left"><DialogTitle>{link.title}</DialogTitle><DialogDescription>{link.text}</DialogDescription></DialogHeader>
      <Input value={link.url} readOnly aria-label="Link" onFocus={(event) => event.currentTarget.select()} />
      {copied === false && <p role="alert" className="text-sm text-destructive">Copying was blocked. Select the link and copy it.</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => { setCopied(null); close(); }}>Close</Button>
        <Button type="button" onClick={async () => setCopied(await copyTextToClipboard(link.url))}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy link"}</Button>
      </DialogFooter>
      <span role="status" className="sr-only">{copied ? "Link copied." : ""}</span>
    </DialogContent>}
  </Dialog>;
}

export function PeopleManager({ people, invitations, emailOn, currentUserId }: { people: Person[]; invitations: Invite[]; emailOn: boolean; currentUserId: string }) {
  const router = useRouter();
  const address = useListAddress();
  const [inviting, setInviting] = useState(false), [inviteRole, setInviteRole] = useState<StaffRole>("recruiter");
  const [editing, setEditing] = useState<Person | null>(null), [role, setRole] = useState<StaffRole>("recruiter");
  const [link, setLink] = useState<LinkWindow | null>(null);
  const [error, setError] = useState(""), [working, setWorking] = useState("");
  const [ask, question] = useAsk();

  const query = address.get("search").toLocaleLowerCase(), roles = address.many("role"), states = address.many("status");
  const filtered = Boolean(query || roles.length || states.length);
  const found = people.filter((person) => (!query || `${person.name} ${person.email}`.toLocaleLowerCase().includes(query))
    && (!roles.length || roles.includes(person.role)) && (!states.length || states.includes(person.active ? "active" : "off")));
  const page = Math.min(Math.max(1, Number(address.get("page")) || 1), Math.max(1, Math.ceil(found.length / pageSize)));
  const rows = found.slice((page - 1) * pageSize, page * pageSize);

  async function act(id: string, change: () => Promise<string | void>) {
    setWorking(id); setError(""); clearToast();
    try { const text = await change(); if (text) toast(text); router.refresh(); } catch (failure) { setError(problem(failure)); } finally { setWorking(""); }
  }
  const told = (result: string, email: string) => {
    if (result === "sent") return `Invitation sent to ${email}`;
    if (result === "failed") throw new Error(`The invitation is saved, but the email to ${email} could not be sent. Send it again, or copy its link.`);
  };

  async function invite(form: FormData) {
    setError(""); clearToast();
    const email = String(form.get("email")).trim().toLowerCase();
    const result = await send<{ email: string }>("/api/invitations", "POST", { email, role: inviteRole });
    router.refresh();
    try { toast(told(result.email, email) ?? "Invitation created. Copy its link and share it."); } catch (failure) { setError(problem(failure)); }
  }
  async function deactivate(person: Person) {
    const booked = person.bookedInterviews;
    if (!await ask({ title: `Deactivate ${person.name}?`, action: "Deactivate", destructive: true,
      text: `${booked ? `${booked} booked ${booked === 1 ? "interview is" : "interviews are"} still ahead with this person. Give ${booked === 1 ? "it" : "them"} to someone else first, or tell the candidates. ` : ""}They are signed out at once and cannot sign in. What they wrote stays. You can activate them again.` })) return;
    void act(person.id, async () => { await send(`/api/staff/${person.id}/deactivate`, "POST"); return `${person.name} was deactivated`; });
  }
  async function cancel(invite: Invite) {
    if (!await ask({ title: "Cancel this invitation?", text: `The link for ${invite.email} stops working at once.`, action: "Cancel invitation", destructive: true })) return;
    void act(invite.id, async () => { await send(`/api/invitations/${invite.id}`, "DELETE"); return "Invitation cancelled"; });
  }

  return <div className="grid min-w-0 gap-6">
    {error && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
    <div className="grid min-w-0 gap-4">
      <div data-list-tools="">
        <MultiSelect label="Role" all="All roles" many="roles" className="md:w-40" options={staffRoles.map((value) => ({ value, label: roleLabels[value] }))} value={roles} onChange={(next) => address.change({ role: next.join(",") })} />
        <MultiSelect label="Status" all="All statuses" many="statuses" className="md:w-40" options={[{ value: "active", label: "Active" }, { value: "off", label: "Deactivated" }]} value={states} onChange={(next) => address.change({ status: next.join(",") })} />
        <ListSearch label="Search people" placeholder="Search people" value={address.get("search")} onChange={(search) => address.change({ search })} />
        <Button type="button" onClick={() => setInviting(true)}><UserPlus />Invite teammate</Button>
      </div>
      <div data-table-frame="" role="region" aria-label="People" tabIndex={0} className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{found.length} {found.length === 1 ? "person" : "people"}</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead className="w-10 text-right"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((person) => <TableRow key={person.id} id={`staff-${person.id}`} aria-busy={working === person.id}>
            <TableCell><PersonCell id={person.userId} label={person.name} name={person.name} detail={person.email} badge={person.userId === currentUserId ? <span className="font-normal text-muted-foreground">You</span> : null} /></TableCell>
            <TableCell className="whitespace-nowrap">{roleLabels[person.role]}</TableCell>
            <TableCell><Badge variant="secondary" data-status-badge={person.active ? "success" : "neutral"}>{person.active ? "Active" : "Deactivated"}</Badge></TableCell>
            <TableCell data-compact-actions="" className="text-right"><RowMenu name={person.name} actions={[
              { label: "Change role", run: () => { setRole(person.role); setEditing(person); } },
              person.active && { label: "Create password link", run: () => void act(person.id, async () => {
                const result = await send<{ resetUrl: string }>(`/api/staff/${person.id}/reset-link`, "POST");
                setLink({ title: `New password for ${person.name}`, text: "Give this link only to this person. It works once and for one hour. The password they use now keeps working until then.", url: result.resetUrl });
              }) },
              person.active ? person.userId !== currentUserId && { label: "Deactivate", destructive: true, run: () => void deactivate(person) }
                : { label: "Activate", run: () => void act(person.id, async () => { await send(`/api/staff/${person.id}/reactivate`, "POST"); return `${person.name} can sign in again`; }) },
            ]} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>
        {!rows.length && <EmptyList icon={UsersRound} title="No matching people" text="Try another search or clear your filters." clear={filtered ? address.clear : undefined} />}
      </div>
      <Pager page={page} pageSize={pageSize} total={found.length} noun="people" onPage={(next) => address.change({ page: String(next) })} />
    </div>

    {invitations.length > 0 && <section aria-labelledby="invitations-title" id="pending" className="grid min-w-0 gap-3">
      <div><h3 id="invitations-title" className="text-base font-semibold">Invitations</h3><p className="text-sm text-muted-foreground">{emailOn ? "These people have not joined yet." : "These people have not joined yet. Email is off, so copy each link and share it yourself."}</p></div>
      <div data-table-frame="" role="region" aria-label="Invitations" tabIndex={0} className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead className="whitespace-nowrap">{invitations.length} {invitations.length === 1 ? "invitation" : "invitations"}</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>Works until</TableHead><TableHead className="w-10 text-right"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{invitations.map((invite) => { const state = inviteState(invite); return <TableRow key={invite.id} id={`invite-${invite.id}`} aria-busy={working === invite.id}>
            <TableCell className="min-w-48 font-medium [overflow-wrap:anywhere]">{invite.email}</TableCell>
            <TableCell className="whitespace-nowrap">{roleLabels[invite.role]}</TableCell>
            <TableCell><Badge variant="secondary" data-status-badge={state.tone}>{state.label}</Badge></TableCell>
            <TableCell className="whitespace-nowrap">{invite.expired ? <span className="text-muted-foreground">Ended {day.format(invite.expiresAt)}</span> : day.format(invite.expiresAt)}</TableCell>
            <TableCell data-compact-actions="" className="text-right"><RowMenu name={invite.email} actions={[
              !!invite.inviteUrl && { label: "Copy link", run: () => setLink({ title: "Invitation link", text: `Only for ${invite.email}. It works once, until ${day.format(invite.expiresAt)}.`, url: invite.inviteUrl! }) },
              (emailOn || invite.expired) && { label: emailOn ? "Send again" : "Create new link", run: () => void act(invite.id, async () => told((await send<{ email: string }>(`/api/invitations/${invite.id}/send`, "POST")).email, invite.email) ?? "New link created. Copy it and share it.") },
              { label: "Cancel invitation", destructive: true, run: () => void cancel(invite) },
            ]} /></TableCell>
          </TableRow>; })}</TableBody>
        </Table>
      </div>
    </section>}

    <FormWindow open={inviting} close={() => setInviting(false)} title="Invite a teammate" action={emailOn ? "Send invitation" : "Create invitation"} save={invite}
      text={emailOn ? "They get an email with a link to join." : "Email is off. You get a link to share with them yourself."}>
      <div className="grid gap-2"><Label htmlFor="invite-email">Email address</Label><Input id="invite-email" name="email" type="email" placeholder="name@company.com" maxLength={320} required /></div>
      <RoleField value={inviteRole} onChange={setInviteRole} />
    </FormWindow>
    <FormWindow open={editing !== null} close={() => setEditing(null)} title={`Role of ${editing?.name ?? ""}`} action="Save role" save={async () => {
      if (!editing || editing.role === role) return;
      await send(`/api/staff/${editing.id}/role`, "PATCH", { role });
      toast(`${editing.name} is now ${roleLabels[role]}`);
      router.refresh();
    }}><RoleField value={role} onChange={setRole} />{editing && roleChangeWarning(editing.role, role) && <p role="status" className="text-sm">{roleChangeWarning(editing.role, role)}</p>}</FormWindow>
    <CopyWindow link={link} close={() => setLink(null)} />
    {question}
  </div>;
}
