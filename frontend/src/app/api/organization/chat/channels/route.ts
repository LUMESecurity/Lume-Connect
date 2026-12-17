import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  isMissingAttachmentColumnError,
  filterActiveOrgMemberIds,
  isOrgAdmin,
  mapPresenceToOnlineStatus,
} from "@/lib/supabase/chat-server";
import {
  ChatChannel,
  ChatTeammate,
  OrganizationMember,
} from "@/lib/supabase/types";

// GET /api/organization/chat/channels
// Returns Group Channels (auto-seeding #general if empty), 1-on-1 DMs, teammates with presence, and unread counts
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const [
      { data: membersData, error: membersErr },
      { data: presenceData },
      { data: channelsData, error: channelsErr },
    ] = await Promise.all([
      ctx.db
        .from("organization_members")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .neq("status", "deactivated")
        .order("display_name", { ascending: true }),
      ctx.db
        .from("user_presence")
        .select("user_id, email, presence_status, last_seen_at")
        .eq("organization_id", ctx.organizationId),
      ctx.db
        .from("chat_channels")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .order("updated_at", { ascending: false }),
    ]);

    if (channelsErr) {
      if (isMissingTableError(channelsErr)) {
        return missingTableResponse("chat_channels");
      }
      return NextResponse.json({ error: channelsErr.message }, { status: 500 });
    }

    if (membersErr && isMissingTableError(membersErr)) {
      return missingTableResponse("organization_members");
    }

    const activeMembers: OrganizationMember[] = (
      (membersData as OrganizationMember[]) || [ctx.currentMember]
    ).filter((m) => m.status !== "deactivated");

    // Map live presence onto teammates
    const presenceByEmail = new Map<
      string,
      { presence_status?: string; last_seen_at?: string }
    >();
    const presenceByUserId = new Map<
      string,
      { presence_status?: string; last_seen_at?: string }
    >();
    for (const p of presenceData || []) {
      if (p.email) presenceByEmail.set(p.email.toLowerCase(), p);
      if (p.user_id) presenceByUserId.set(p.user_id, p);
    }

    const teammates: ChatTeammate[] = activeMembers.map((m) => {
      const p =
        (m.user_id ? presenceByUserId.get(m.user_id) : undefined) ||
        presenceByEmail.get(m.email.toLowerCase());
      const effectivePresence = p?.presence_status || m.presence_status || "offline";
      return {
        ...m,
        online_status: mapPresenceToOnlineStatus(effectivePresence),
        last_seen_at: p?.last_seen_at || m.updated_at || null,
      };
    });

    let allChannels: ChatChannel[] = (channelsData as ChatChannel[]) || [];
    const hasGroupChannel = allChannels.some((c) => c.type === "group");

    // Auto-seed #general for the organization if zero group channels exist
    if (!hasGroupChannel) {
      const now = new Date().toISOString();
      const { data: generalChannel, error: seedErr } = await ctx.db
        .from("chat_channels")
        .insert({
          organization_id: ctx.organizationId,
          name: "general",
          description: "Organization-wide team announcements and discussions",
          type: "group",
          created_by: UUID_REGEX.test(ctx.session.user?.id || "")
            ? ctx.session.user!.id
            : null,
          created_at: now,
          updated_at: now,
        })
        .select("*")
        .single();

      if (seedErr) {
        if (isMissingTableError(seedErr)) {
          return missingTableResponse("chat_channels");
        }
        return NextResponse.json({ error: seedErr.message }, { status: 500 });
      }

      if (generalChannel) {
        const seedMembers = activeMembers.map((m) => ({
          channel_id: generalChannel.id,
          member_id: m.id,
          role: m.id === ctx.currentMember.id ? "admin" : "member",
        }));
        if (seedMembers.length > 0) {
          await ctx.db
            .from("chat_channel_members")
            .upsert(seedMembers, { onConflict: "channel_id,member_id" });
        }
        allChannels = [generalChannel as ChatChannel, ...allChannels];
      }
    } else {
      // Ensure current member is included in #general without overwriting admin role
      const general = allChannels.find(
        (c) => c.type === "group" && c.name?.toLowerCase() === "general"
      );
      if (general) {
        await ctx.db.from("chat_channel_members").upsert(
          {
            channel_id: general.id,
            member_id: ctx.currentMember.id,
            role: isOrgAdmin(ctx) ? "admin" : "member",
          },
          { onConflict: "channel_id,member_id", ignoreDuplicates: true }
        );
      }
    }

    const channelIds = allChannels.map((c) => c.id);
    if (channelIds.length === 0) {
      return NextResponse.json({
        success: true,
        channels: [],
        teammates,
        currentMember: ctx.currentMember,
        organizationId: ctx.organizationId,
      });
    }

    const [
      { data: membershipsData, error: memListErr },
      { data: receiptsData },
      { data: recentMessagesInitial, error: recentMsgErr },
      messagesQueryRes,
    ] = await Promise.all([
      ctx.db
        .from("chat_channel_members")
        .select("channel_id, member_id, role")
        .in("channel_id", channelIds),
      ctx.db
        .from("chat_read_receipts")
        .select("channel_id, last_read_at")
        .eq("member_id", ctx.currentMember.id)
        .in("channel_id", channelIds),
      ctx.db
        .from("chat_messages")
        .select("id, channel_id, sender_id, content, attachment_name, deleted_at, created_at")
        .select("id, channel_id, sender_id, content, mentions, deleted_at, created_at")
        .in("channel_id", channelIds)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    let recentMessagesData: Array<{
    let recentMessagesData = messagesQueryRes.data as Array<{
      id: string;
      channel_id: string;
      sender_id?: string | null;
      content: string;
      attachment_name?: string | null;
      deleted_at?: string | null;
      created_at: string;
    }> | null = recentMessagesInitial;

    if (recentMsgErr && isMissingAttachmentColumnError(recentMsgErr)) {
      const { data: fallbackMsgs } = await ctx.db
      mentions?: string[] | null;
      deleted_at?: string | null;
      created_at: string;
    }> | null;

    if (messagesQueryRes.error && isMissingTableError(messagesQueryRes.error)) {
      // Fallback when mentions column has not been migrated yet
      const fallbackMsgs = await ctx.db
        .from("chat_messages")
        .select("id, channel_id, sender_id, content, deleted_at, created_at")
        .in("channel_id", channelIds)
        .order("created_at", { ascending: false })
        .limit(500);
      recentMessagesData = fallbackMsgs;
      recentMessagesData = (fallbackMsgs.data || []) as typeof recentMessagesData;
    }

    if (memListErr && isMissingTableError(memListErr)) {
      return missingTableResponse("chat_channel_members");
    }

    const membersByChannel = new Map<string, string[]>();
    const myRoleByChannel = new Map<string, string>();
    for (const row of (membershipsData as Array<{
      channel_id: string;
      member_id: string;
      role?: string;
    }>) || []) {
      if (!membersByChannel.has(row.channel_id)) {
        membersByChannel.set(row.channel_id, []);
      }
      membersByChannel.get(row.channel_id)!.push(row.member_id);
      if (row.member_id === ctx.currentMember.id && row.role) {
        myRoleByChannel.set(row.channel_id, row.role);
      }
    }

    const receiptByChannel = new Map<string, string>();
    for (const r of receiptsData || []) {
      if (r.last_read_at) {
        receiptByChannel.set(r.channel_id, r.last_read_at);
      }
    }

    const unreadByChannel = new Map<string, number>();
    const unreadMentionsByChannel = new Map<string, number>();
    const lastMessageByChannel = new Map<
      string,
      { preview: string; created_at: string }
    >();

    for (const msg of recentMessagesData || []) {
      if (!lastMessageByChannel.has(msg.channel_id)) {
        lastMessageByChannel.set(msg.channel_id, {
          preview: msg.deleted_at
            ? "This message was deleted"
            : msg.content || (msg.attachment_name ? `📎 ${msg.attachment_name}` : ""),
          created_at: msg.created_at,
        });
      }

      if (msg.sender_id && msg.sender_id !== ctx.currentMember.id && !msg.deleted_at) {
        const lastReadAt = receiptByChannel.get(msg.channel_id);
        const isUnread =
          !lastReadAt ||
          new Date(msg.created_at).getTime() > new Date(lastReadAt).getTime();
        if (isUnread) {
          unreadByChannel.set(
            msg.channel_id,
            (unreadByChannel.get(msg.channel_id) || 0) + 1
          );
          if (
            Array.isArray(msg.mentions) &&
            msg.mentions.includes(ctx.currentMember.id)
          ) {
            unreadMentionsByChannel.set(
              msg.channel_id,
              (unreadMentionsByChannel.get(msg.channel_id) || 0) + 1
            );
          }
        }
      }
    }

    const teammateMap = new Map(teammates.map((t) => [t.id, t]));

    const visibleChannels: ChatChannel[] = allChannels
      .filter((ch) => {
        const memberIds = membersByChannel.get(ch.id) || [];
        return memberIds.includes(ctx.currentMember.id);
      })
      .map((ch) => {
        const memberIds = membersByChannel.get(ch.id) || [];
        const lastMsg = lastMessageByChannel.get(ch.id);
        let peerMember: OrganizationMember | null = null;
        if (ch.type === "direct") {
          const peerId = memberIds.find((id) => id !== ctx.currentMember.id);
          if (peerId) {
            peerMember = teammateMap.get(peerId) || null;
          }
        }
        return {
          ...ch,
          member_ids: memberIds,
          member_count: memberIds.length,
          my_role: myRoleByChannel.get(ch.id) || "member",
          unread_count: unreadByChannel.get(ch.id) || 0,
          unread_mention_count: unreadMentionsByChannel.get(ch.id) || 0,
          peer_member: peerMember,
          last_message_preview: lastMsg?.preview || null,
          last_message_at: lastMsg?.created_at || ch.updated_at,
        };
      });

    return NextResponse.json(
      {
        success: true,
        channels: visibleChannels,
        teammates,
        currentMember: ctx.currentMember,
        organizationId: ctx.organizationId,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load chat channels";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/chat/channels - Create Group Channel OR get-or-create 1-on-1 DM
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const type = body.type === "direct" ? "direct" : "group";

    if (type === "direct") {
      const targetMemberId =
        typeof body.targetMemberId === "string" ? body.targetMemberId.trim() : "";

      if (!targetMemberId || !UUID_REGEX.test(targetMemberId)) {
        return NextResponse.json(
          { error: "A valid targetMemberId is required for a direct chat." },
          { status: 400 }
        );
      }

      if (targetMemberId === ctx.currentMember.id) {
        return NextResponse.json(
          { error: "Cannot open a 1-on-1 direct chat with yourself." },
          { status: 400 }
        );
      }

      const { data: targetMember } = await ctx.db
        .from("organization_members")
        .select("*")
        .eq("id", targetMemberId)
        .eq("organization_id", ctx.organizationId)
        .neq("status", "deactivated")
        .maybeSingle();

      if (!targetMember) {
        return NextResponse.json(
          { error: "Teammate not found in this organization." },
          { status: 404 }
        );
      }

      const directKey = [ctx.currentMember.id, targetMemberId].sort().join(":");

      const { data: existingChannel, error: lookupErr } = await ctx.db
        .from("chat_channels")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .eq("direct_key", directKey)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingTableError(lookupErr)) {
          return missingTableResponse("chat_channels");
        }
        return NextResponse.json({ error: lookupErr.message }, { status: 500 });
      }

      if (existingChannel) {
        await ctx.db.from("chat_channel_members").upsert(
          [
            { channel_id: existingChannel.id, member_id: ctx.currentMember.id, role: "member" },
            { channel_id: existingChannel.id, member_id: targetMemberId, role: "member" },
          ],
          { onConflict: "channel_id,member_id" }
        );

        return NextResponse.json(
          {
            success: true,
            channel: {
              ...existingChannel,
              member_ids: [ctx.currentMember.id, targetMemberId],
              member_count: 2,
              peer_member: targetMember,
            },
          },
          { status: 200 }
        );
      }

      const now = new Date().toISOString();
      const { data: createdDirect, error: createErr } = await ctx.db
        .from("chat_channels")
        .insert({
          organization_id: ctx.organizationId,
          name: null,
          description: null,
          type: "direct",
          direct_key: directKey,
          created_by: UUID_REGEX.test(ctx.session.user?.id || "")
            ? ctx.session.user!.id
            : null,
          created_at: now,
          updated_at: now,
        })
        .select("*")
        .single();

      if (createErr) {
        if (isMissingTableError(createErr)) {
          return missingTableResponse("chat_channels");
        }
        return NextResponse.json({ error: createErr.message }, { status: 500 });
      }

      await ctx.db.from("chat_channel_members").upsert(
        [
          { channel_id: createdDirect.id, member_id: ctx.currentMember.id, role: "member" },
          { channel_id: createdDirect.id, member_id: targetMemberId, role: "member" },
        ],
        { onConflict: "channel_id,member_id" }
      );

      return NextResponse.json(
        {
          success: true,
          channel: {
            ...createdDirect,
            member_ids: [ctx.currentMember.id, targetMemberId],
            member_count: 2,
            unread_count: 0,
            peer_member: targetMember,
          },
        },
        { status: 201 }
      );
    }

    // Group Channel creation
    const rawName = typeof body.name === "string" ? body.name.trim() : "";
    const normalizedName = rawName.replace(/^#/, "").trim();
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const rawTeamId = body.teamId ?? body.team_id ?? null;
    let validatedTeamId: string | null = null;

    if (typeof rawTeamId === "string" && rawTeamId.trim()) {
      const cleanTeamId = rawTeamId.trim();
      if (!UUID_REGEX.test(cleanTeamId)) {
        return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
      }
      const { data: teamRow, error: teamErr } = await ctx.db
        .from("organization_teams")
        .select("id")
        .eq("id", cleanTeamId)
        .eq("organization_id", ctx.organizationId)
        .maybeSingle();

      if (teamErr && isMissingTableError(teamErr)) {
        return missingTableResponse("organization_teams");
      }
      if (!teamRow) {
        return NextResponse.json(
          { error: "Selected team not found in this organization." },
          { status: 404 }
        );
      }
      validatedTeamId = cleanTeamId;
    }

    if (!normalizedName) {
      return NextResponse.json(
        { error: "Channel name is required." },
        { status: 400 }
      );
    }

    const requestedIds = Array.isArray(body.memberIds) ? body.memberIds : [];
    const activeValidIds = await filterActiveOrgMemberIds(
      ctx.db,
      ctx.organizationId,
      requestedIds
    );
    const validMemberIds = Array.from(
      new Set([ctx.currentMember.id, ...activeValidIds])
    );

    const now = new Date().toISOString();
    const insertPayload: Record<string, unknown> = {
      organization_id: ctx.organizationId,
      name: normalizedName,
      description: description || null,
      type: "group",
      direct_key: null,
      created_by: UUID_REGEX.test(ctx.session.user?.id || "")
        ? ctx.session.user!.id
        : null,
      created_at: now,
      updated_at: now,
    };
    if (validatedTeamId) {
      insertPayload.team_id = validatedTeamId;
    }

    const { data: createdGroup, error: groupErr } = await ctx.db
      .from("chat_channels")
      .insert(insertPayload)
      .select("*")
      .single();

    if (groupErr) {
      if (isMissingTableError(groupErr)) {
        return missingTableResponse("chat_channels");
      }
      return NextResponse.json({ error: groupErr.message }, { status: 500 });
    }

    await ctx.db.from("chat_channel_members").upsert(
      validMemberIds.map((memberId) => ({
        channel_id: createdGroup.id,
        member_id: memberId,
        role: memberId === ctx.currentMember.id ? "admin" : "member",
      })),
      { onConflict: "channel_id,member_id" }
    );

    return NextResponse.json(
      {
        success: true,
        channel: {
          ...createdGroup,
          member_ids: validMemberIds,
          member_count: validMemberIds.length,
          my_role: "admin",
          unread_count: 0,
          unread_mention_count: 0,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to create channel";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
