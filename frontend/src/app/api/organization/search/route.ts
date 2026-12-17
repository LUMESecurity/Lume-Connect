import { NextResponse } from "next/server";
import { isMissingTableError, requireOrgApiContext } from "@/lib/supabase/org-api";
import {
  GlobalSearchCategory,
  GlobalSearchResult,
  GlobalSearchResultType,
} from "@/lib/supabase/types";

const VALID_CATEGORIES = new Set<GlobalSearchCategory>([
  "all",
  "messages",
  "people",
  "teams",
  "channels",
  "files",
  "tasks",
  "meetings",
]);

function escapeIlikeValue(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/"/g, '\\"');
}

function makeQuotedLikeFilter(columns: string[], escapedPattern: string): string {
  return columns
    .map((col) => `${col}.ilike."%${escapedPattern}%"`)
    .join(",");
}

function truncateText(text: string | null | undefined, max = 140): string | null {
  if (!text) return null;
  const clean = text.trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

// GET /api/organization/search?q=<text>&type=<category>
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { searchParams } = new URL(request.url);
    const rawQuery = (searchParams.get("q") || "").trim();
    const rawType = (searchParams.get("type") || "all").trim().toLowerCase();
    const category: GlobalSearchCategory = VALID_CATEGORIES.has(
      rawType as GlobalSearchCategory
    )
      ? (rawType as GlobalSearchCategory)
      : "all";

    if (rawQuery.length < 2) {
      return NextResponse.json(
        {
          success: true,
          query: rawQuery,
          type: category,
          results: [] as GlobalSearchResult[],
          counts: {
            all: 0,
            messages: 0,
            people: 0,
            teams: 0,
            channels: 0,
            files: 0,
            tasks: 0,
            meetings: 0,
          },
        },
        { status: 200 }
      );
    }

    const escaped = escapeIlikeValue(rawQuery);
    const shouldQuery = (target: GlobalSearchResultType) =>
      category === "all" || category === target;

    // Fetch caller's channel memberships upfront to strictly enforce private DM/channel isolation
    let memberChannelIds: string[] = [];
    if (shouldQuery("messages") || shouldQuery("channels")) {
      const { data: memberships, error: memErr } = await ctx.db
        .from("chat_channel_members")
        .select("channel_id")
        .eq("member_id", ctx.currentMember.id);

      if (!memErr && memberships) {
        memberChannelIds = Array.from(
          new Set(memberships.map((m: { channel_id: string }) => m.channel_id))
        );
      }
    }

    const searchMessages = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("messages") || memberChannelIds.length === 0) return [];

      const [{ data: msgs, error: msgErr }, { data: chRows }] =
        await Promise.all([
          ctx.db
            .from("chat_messages")
            .select("id, channel_id, sender_name, content, created_at")
            .eq("organization_id", ctx.organizationId)
            .in("channel_id", memberChannelIds)
            .is("deleted_at", null)
            .ilike("content", `%${escaped}%`)
            .order("created_at", { ascending: false })
            .limit(8),
          ctx.db
            .from("chat_channels")
            .select("id, name, type")
            .eq("organization_id", ctx.organizationId)
            .in("id", memberChannelIds),
        ]);

      if (msgErr) {
        if (isMissingTableError(msgErr)) return [];
        throw new Error(msgErr.message);
      }

      const channelNameMap = new Map<string, string>();
      for (const ch of (chRows as Array<{ id: string; name?: string | null; type: string }>) || []) {
        channelNameMap.set(
          ch.id,
          ch.type === "direct" ? "Direct Message" : `#${ch.name || "channel"}`
        );
      }

      return ((msgs as Array<{
        id: string;
        channel_id: string;
        sender_name?: string | null;
        content: string;
        created_at: string;
      }>) || []).map((msg) => ({
        id: msg.id,
        type: "messages",
        title: msg.sender_name?.trim() || "Team Member",
        subtitle: channelNameMap.get(msg.channel_id) || "Team Chat",
        snippet: truncateText(msg.content, 140),
        href: `/organization/chat?channelId=${msg.channel_id}&messageId=${msg.id}`,
        badge: "Message",
        timestamp: msg.created_at,
      }));
    };

    const searchPeople = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("people")) return [];

      const { data: people, error } = await ctx.db
        .from("organization_members")
        .select(
          "id, display_name, email, job_title, role, presence_status, status"
        )
        .eq("organization_id", ctx.organizationId)
        .neq("status", "deactivated")
        .or(
          makeQuotedLikeFilter(["display_name", "email", "job_title"], escaped)
        )
        .order("display_name", { ascending: true })
        .limit(8);

      if (error) {
        if (isMissingTableError(error)) return [];
        throw new Error(error.message);
      }

      return ((people as Array<{
        id: string;
        display_name?: string | null;
        email: string;
        job_title?: string | null;
        role: string;
        presence_status?: string | null;
      }>) || []).map((person) => {
        const displayName =
          person.display_name?.trim() || person.email.split("@")[0];
        const isSelf = person.id === ctx.currentMember.id;
        return {
          id: person.id,
          type: "people",
          title: displayName,
          subtitle: person.job_title?.trim() || person.email,
          snippet: person.email,
          href: isSelf
            ? "/organization/profile"
            : `/organization/chat?memberId=${person.id}`,
          badge: person.presence_status?.replace("_", " ") || "member",
        };
      });
    };

    const searchTeams = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("teams")) return [];

      const { data: teams, error } = await ctx.db
        .from("organization_teams")
        .select("id, name, description, created_at")
        .eq("organization_id", ctx.organizationId)
        .or(makeQuotedLikeFilter(["name", "description"], escaped))
        .order("name", { ascending: true })
        .limit(8);

      if (error) {
        if (isMissingTableError(error)) return [];
        throw new Error(error.message);
      }

      return ((teams as Array<{
        id: string;
        name: string;
        description?: string | null;
        created_at: string;
      }>) || []).map((team) => ({
        id: team.id,
        type: "teams",
        title: team.name,
        subtitle: "Workspace Team",
        snippet: truncateText(team.description, 120),
        href: `/organization/chat?teamId=${team.id}`,
        badge: "Team",
        timestamp: team.created_at,
      }));
    };

    const searchChannels = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("channels") || memberChannelIds.length === 0) return [];

      const { data: channels, error } = await ctx.db
        .from("chat_channels")
        .select("id, name, description, updated_at")
        .eq("organization_id", ctx.organizationId)
        .eq("type", "group")
        .in("id", memberChannelIds)
        .or(makeQuotedLikeFilter(["name", "description"], escaped))
        .order("name", { ascending: true })
        .limit(8);

      if (error) {
        if (isMissingTableError(error)) return [];
        throw new Error(error.message);
      }

      return ((channels as Array<{
        id: string;
        name?: string | null;
        description?: string | null;
        updated_at: string;
      }>) || []).map((ch) => ({
        id: ch.id,
        type: "channels",
        title: `#${ch.name || "channel"}`,
        subtitle: "Group Channel",
        snippet: truncateText(ch.description, 120),
        href: `/organization/chat?channelId=${ch.id}`,
        badge: "Channel",
        timestamp: ch.updated_at,
      }));
    };

    const searchFiles = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("files")) return [];

      const { data: files, error } = await ctx.db
        .from("organization_files")
        .select("id, name, file_name, mime_type, created_at")
        .eq("organization_id", ctx.organizationId)
        .or(makeQuotedLikeFilter(["name", "file_name"], escaped))
        .order("created_at", { ascending: false })
        .limit(8);

      if (error) {
        // Optional table: skip quietly if not created yet
        if (isMissingTableError(error)) return [];
        return [];
      }

      return ((files as Array<{
        id: string;
        name?: string | null;
        file_name?: string | null;
        mime_type?: string | null;
        created_at?: string;
      }>) || []).map((f) => ({
        id: f.id,
        type: "files",
        title: f.name || f.file_name || "Shared File",
        subtitle: f.mime_type || "Organization File",
        snippet: null,
        href: "/organization/dashboard?view=files",
        badge: "File",
        timestamp: f.created_at || null,
      }));
    };

    const searchTasks = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("tasks")) return [];

      const { data: tasks, error } = await ctx.db
        .from("organization_tasks")
        .select(
          "id, ticket_code, title, description, status, priority, assignee_name, updated_at"
        )
        .eq("organization_id", ctx.organizationId)
        .or(
          makeQuotedLikeFilter(
            ["title", "description", "ticket_code", "assignee_name"],
            escaped
          )
        )
        .order("updated_at", { ascending: false })
        .limit(8);

      if (error) {
        if (isMissingTableError(error)) return [];
        throw new Error(error.message);
      }

      return ((tasks as Array<{
        id: string;
        ticket_code?: string | null;
        title: string;
        description?: string | null;
        status: string;
        priority: string;
        assignee_name?: string | null;
        updated_at: string;
      }>) || []).map((task) => ({
        id: task.id,
        type: "tasks",
        title: task.ticket_code
          ? `${task.ticket_code}: ${task.title}`
          : task.title,
        subtitle: task.assignee_name
          ? `Assigned to ${task.assignee_name}`
          : `Priority: ${task.priority}`,
        snippet: truncateText(task.description, 120),
        href: `/organization/tasks?taskId=${task.id}`,
        badge: task.status.replace("_", " "),
        timestamp: task.updated_at,
      }));
    };

    const searchMeetings = async (): Promise<GlobalSearchResult[]> => {
      if (!shouldQuery("meetings")) return [];

      const { data: events, error } = await ctx.db
        .from("organization_events")
        .select("id, title, description, start_at, status, meeting_url")
        .eq("organization_id", ctx.organizationId)
        .or(makeQuotedLikeFilter(["title", "description"], escaped))
        .order("start_at", { ascending: false })
        .limit(8);

      if (error) {
        if (isMissingTableError(error)) return [];
        throw new Error(error.message);
      }

      return ((events as Array<{
        id: string;
        title: string;
        description?: string | null;
        start_at: string;
        status: string;
      }>) || []).map((ev) => ({
        id: ev.id,
        type: "meetings",
        title: ev.title,
        subtitle: new Date(ev.start_at).toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
        snippet: truncateText(ev.description, 120),
        href: `/organization/calendar?eventId=${ev.id}`,
        badge: ev.status === "cancelled" ? "Cancelled" : "Meeting",
        timestamp: ev.start_at,
      }));
    };

    const settled = await Promise.allSettled([
      searchMessages(),
      searchPeople(),
      searchTeams(),
      searchChannels(),
      searchFiles(),
      searchTasks(),
      searchMeetings(),
    ]);

    const extract = (idx: number): GlobalSearchResult[] => {
      const res = settled[idx];
      return res?.status === "fulfilled" ? res.value : [];
    };

    const messages = extract(0);
    const people = extract(1);
    const teams = extract(2);
    const channels = extract(3);
    const files = extract(4);
    const tasks = extract(5);
    const meetings = extract(6);

    const results: GlobalSearchResult[] = [
      ...people,
      ...teams,
      ...channels,
      ...messages,
      ...tasks,
      ...meetings,
      ...files,
    ];

    return NextResponse.json(
      {
        success: true,
        query: rawQuery,
        type: category,
        results,
        counts: {
          all: results.length,
          messages: messages.length,
          people: people.length,
          teams: teams.length,
          channels: channels.length,
          files: files.length,
          tasks: tasks.length,
          meetings: meetings.length,
        },
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to search workspace";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
