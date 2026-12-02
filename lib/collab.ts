/**
 * Supabase-based Collaboration System (admin client) with strict ownership
 * and collaborator role authorization.
 */

import { db } from "./supabase/admin";
import { getNoteWithChunks } from "./rag/store";
import { randomUUID } from "crypto";

export type CollabRole = "editor" | "viewer";
export type NoteAccessLevel = "owner" | "editor" | "viewer";

export interface Collaborator {
  id: string;
  name: string;
  role: CollabRole;
  invitedAt: string;
  status: "pending" | "accepted";
}

export interface ChatMessage {
  id: string;
  senderName: string;
  content: string;
  parentId?: string;
  createdAt: string;
  isAI?: boolean;
  mentions?: string[];
}

export interface PresenceEntry {
  name: string;
  role: CollabRole;
  lastActive: number;
}

export interface NoteVersion {
  version: number;
  title: string;
  summary: string;
  changedBy: string;
  createdAt: string;
}

const PRESENCE_TTL_MS = 60_000;

export interface NoteAccessCheck {
  ok: boolean;
  status: number;
  error?: string;
  role?: NoteAccessLevel;
}

/**
 * Verifikasi bahwa user adalah pemilik catatan atau kolaborator resmi yang sudah diterima.
 * Menutup celah IDOR lintas akun pada sub-route notes/[id]/*.
 */
export async function authorizeNoteAccess(
  noteId: string,
  userId: string,
  requiredRole: NoteAccessLevel = "viewer"
): Promise<NoteAccessCheck> {
  const found = await getNoteWithChunks(noteId);
  if (!found) {
    return { ok: false, status: 404, error: "Catatan tidak ditemukan." };
  }
  if (found.note.user_id === userId) {
    return { ok: true, status: 200, role: "owner" };
  }
  if (requiredRole === "owner") {
    return {
      ok: false,
      status: 403,
      error: "Hanya pemilik catatan yang dapat melakukan tindakan ini.",
    };
  }

  try {
    const { data: collabRow } = await db()
      .from("collaborators")
      .select("role, status")
      .eq("note_id", noteId)
      .eq("user_id", userId)
      .eq("status", "accepted")
      .maybeSingle();

    if (!collabRow) {
      return {
        ok: false,
        status: 403,
        error: "Kamu tidak memiliki akses ke catatan ini.",
      };
    }

    const actualRole: CollabRole = collabRow.role === "editor" ? "editor" : "viewer";
    if (requiredRole === "editor" && actualRole !== "editor") {
      return {
        ok: false,
        status: 403,
        error: "Aksesmu hanya lihat (viewer), tidak dapat mengedit.",
      };
    }

    return { ok: true, status: 200, role: actualRole };
  } catch {
    return {
      ok: false,
      status: 403,
      error: "Gagal memverifikasi akses kolaborasi.",
    };
  }
}

function mapVersionRow(row: Record<string, unknown>): NoteVersion {
  return {
    version: Number(row.version_number ?? row.version ?? 1),
    title: String(row.title ?? ""),
    summary: String(row.summary ?? ""),
    changedBy: String(row.changed_by ?? row.changedBy ?? "Pengguna"),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function mapChatRow(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id ?? ""),
    senderName: String(row.sender_name ?? row.senderName ?? "Pengguna"),
    content: String(row.content ?? ""),
    parentId: row.parent_id ? String(row.parent_id) : undefined,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    isAI: Boolean(row.is_ai ?? row.isAI),
    mentions: Array.isArray(row.mentions) ? (row.mentions as string[]) : undefined,
  };
}

export async function getNoteCollaboration(noteId: string) {
  try {
    const client = db();
    const nowIso = new Date().toISOString();

    const [versionsRes, collabsRes, tokenRes] = await Promise.all([
      client
        .from("note_versions")
        .select("*")
        .eq("note_id", noteId)
        .order("version_number", { ascending: true }),
      client
        .from("collaborators")
        .select("user_id, name, role, invited_at, status")
        .eq("note_id", noteId),
      client
        .from("invite_tokens")
        .select("token, expires_at")
        .eq("note_id", noteId)
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (versionsRes.error) throw versionsRes.error;

    let inviteToken = tokenRes.data?.token ? String(tokenRes.data.token) : "";
    if (!inviteToken) {
      inviteToken = randomUUID().replace(/-/g, "").slice(0, 16);
      await client.from("invite_tokens").insert({
        token: inviteToken,
        note_id: noteId,
        invitee_name: "Tautan Undangan",
        role: "viewer",
        created_at: nowIso,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
    }

    const collaborators: Collaborator[] = (collabsRes.data ?? []).map((c) => ({
      id: String(c.user_id ?? ""),
      name: String(c.name ?? "Kolaborator"),
      role: c.role === "editor" ? "editor" : "viewer",
      invitedAt: String(c.invited_at ?? nowIso),
      status: c.status === "pending" ? "pending" : "accepted",
    }));

    return {
      inviteToken,
      collaborators,
      versions: (versionsRes.data ?? []).map((r) => mapVersionRow(r as Record<string, unknown>)),
    };
  } catch (error) {
    console.error("[getNoteCollaboration] Error:", error);
    return null;
  }
}

export async function getNoteCollab(noteId: string) {
  const result = await getNoteCollaboration(noteId);
  return (
    result || {
      inviteToken: "",
      collaborators: [],
      versions: [],
    }
  );
}

export async function addCollaborator(
  noteId: string,
  name: string,
  role: CollabRole
): Promise<{ collaborator: Collaborator; inviteToken: string }> {
  const token = randomUUID().replace(/-/g, "").slice(0, 16);
  const nowIso = new Date().toISOString();

  await db().from("invite_tokens").insert({
    token,
    note_id: noteId,
    invitee_name: name,
    role,
    created_at: nowIso,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  });

  return {
    collaborator: {
      id: "",
      name,
      role,
      invitedAt: nowIso,
      status: "pending",
    },
    inviteToken: token,
  };
}

export async function acceptInvite(
  noteId: string,
  token: string,
  userId: string,
  fallbackName?: string
): Promise<boolean> {
  if (!token || !userId) return false;
  try {
    const client = db();
    const { data: invite, error: fetchError } = await client
      .from("invite_tokens")
      .select("*")
      .eq("token", token)
      .eq("note_id", noteId)
      .single();

    if (fetchError || !invite) return false;

    const expiresAt = new Date(invite.expires_at);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt < new Date()) {
      return false;
    }

    await client
      .from("invite_tokens")
      .update({ status: "accepted" })
      .eq("token", token)
      .eq("note_id", noteId);

    const collabName =
      (fallbackName && fallbackName.trim()) ||
      (invite.invitee_name && invite.invitee_name !== "Tautan Undangan"
        ? String(invite.invitee_name)
        : "Kolaborator");

    await client.from("collaborators").upsert(
      {
        note_id: noteId,
        user_id: userId,
        name: collabName.slice(0, 60),
        role: invite.role === "editor" ? "editor" : "viewer",
        invited_at: invite.created_at,
        status: "accepted",
      },
      { onConflict: "note_id,user_id" }
    );

    return true;
  } catch (error) {
    console.error("[acceptInvite] Error:", error);
    return false;
  }
}

export async function removeCollaborator(noteId: string, userId: string): Promise<void> {
  await db()
    .from("collaborators")
    .delete()
    .eq("note_id", noteId)
    .eq("user_id", userId);
}

export async function setCollaboratorStatus(
  noteId: string,
  userId: string,
  status: "pending" | "accepted"
): Promise<boolean> {
  try {
    const { error } = await db()
      .from("collaborators")
      .update({ status })
      .eq("note_id", noteId)
      .eq("user_id", userId);

    return !error;
  } catch {
    return false;
  }
}

export async function listChatMessages(noteId: string, limit = 50): Promise<ChatMessage[]> {
  try {
    const { data, error } = await db()
      .from("chat_messages")
      .select("*")
      .eq("note_id", noteId)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (error) throw error;
    return (data ?? []).map((row) => mapChatRow(row as Record<string, unknown>));
  } catch (error) {
    console.error("[listChatMessages] Error:", error);
    return [];
  }
}

export async function addChatMessage(
  noteId: string,
  senderName: string,
  content: string,
  options?: {
    parentId?: string;
    isAI?: boolean;
    mentions?: string[];
  }
): Promise<ChatMessage> {
  const createdAt = new Date().toISOString();
  const { data, error } = await db()
    .from("chat_messages")
    .insert({
      note_id: noteId,
      sender_name: senderName,
      content,
      parent_id: options?.parentId || null,
      is_ai: options?.isAI || false,
      mentions: options?.mentions || null,
      created_at: createdAt,
    })
    .select("*")
    .single();

  if (error) throw error;
  return mapChatRow(data as Record<string, unknown>);
}

export async function setPresence(
  noteId: string,
  userId: string,
  entry: PresenceEntry
): Promise<void> {
  await db()
    .from("presence")
    .upsert(
      {
        note_id: noteId,
        user_id: userId,
        name: entry.name,
        role: entry.role,
        last_active: entry.lastActive,
        created_at: new Date().toISOString(),
      },
      { onConflict: "note_id,user_id" }
    )
    .select()
    .single();
}

export async function listPresence(
  noteId: string
): Promise<Record<string, PresenceEntry>> {
  try {
    const now = Date.now();
    const { data, error } = await db()
      .from("presence")
      .select("*")
      .eq("note_id", noteId);

    if (error) throw error;

    const validPresence: Record<string, PresenceEntry> = {};
    for (const entry of data ?? []) {
      if (now - Number(entry.last_active ?? 0) < PRESENCE_TTL_MS) {
        validPresence[String(entry.user_id)] = {
          name: String(entry.name ?? "Pengguna"),
          role: entry.role === "editor" ? "editor" : "viewer",
          lastActive: Number(entry.last_active ?? now),
        };
      }
    }

    return validPresence;
  } catch (error) {
    console.error("[listPresence] Error:", error);
    return {};
  }
}

export async function removePresence(noteId: string, userId: string): Promise<void> {
  try {
    await db()
      .from("presence")
      .delete()
      .eq("note_id", noteId)
      .eq("user_id", userId);
  } catch (error) {
    console.error("[removePresence] Error:", error);
  }
}

export async function addVersion(
  noteId: string,
  version: Omit<NoteVersion, "version"> & { version?: number }
): Promise<NoteVersion> {
  const { data: existingVersions } = await db()
    .from("note_versions")
    .select("version_number")
    .eq("note_id", noteId)
    .order("version_number", { ascending: false })
    .limit(1);

  const nextVersion = (existingVersions?.[0]?.version_number ?? 0) + 1;

  const { data, error } = await db()
    .from("note_versions")
    .insert({
      note_id: noteId,
      version_number: version.version || nextVersion,
      title: version.title,
      summary: version.summary,
      changed_by: version.changedBy,
      created_at: version.createdAt || new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error) throw error;
  return mapVersionRow(data as Record<string, unknown>);
}

export async function listVersions(noteId: string): Promise<NoteVersion[]> {
  try {
    const { data, error } = await db()
      .from("note_versions")
      .select("*")
      .eq("note_id", noteId)
      .order("version_number", { ascending: false });

    if (error) throw error;
    return (data ?? []).map((r) => mapVersionRow(r as Record<string, unknown>));
  } catch (error) {
    console.error("[listVersions] Error:", error);
    return [];
  }
}

export async function getVersion(
  noteId: string,
  versionNumber: number
): Promise<NoteVersion | null> {
  try {
    const { data, error } = await db()
      .from("note_versions")
      .select("*")
      .eq("note_id", noteId)
      .eq("version_number", versionNumber)
      .single();

    if (error && error.code !== "PGRST116") throw error;
    return data ? mapVersionRow(data as Record<string, unknown>) : null;
  } catch (error) {
    console.error("[getVersion] Error:", error);
    return null;
  }
}
