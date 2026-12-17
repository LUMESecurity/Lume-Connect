import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { filterActiveOrgMemberIds, isOrgAdmin } from "@/lib/supabase/chat-server";
import {
  OrganizationMember,
  OrganizationTeam,
  OrganizationTeamMember,
} from "@/lib/supabase/types";

type TeamMemberProfile = Pick<
  OrganizationMember,
  | "id"
  | "email"
  | "display_name"
  | "avatar_url"
  | "job_title"
  | "presence_status"
  | "status"
>;

async function loadAuthorizedTeam(
  ctx: NonNullable<Awaited<ReturnType<typeof requireOrgApiContext>>["ctx"]>,
  teamId: string
) {
  const { data: team, error: teamErr } = await ctx.db
    .from("organization_teams")
    .select("*")
    .eq("id", teamId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (teamErr) {
    if (isMissingTableError(teamErr)) {
      return { team: null, errorResponse: missingTableResponse("organization_teams") };
    }
    return {
      team: null,
      errorResponse: NextResponse.json({ error: teamErr.message }, { status: 500 }),
    };
  }

  if (!team) {
    return {
      team: null,
      errorResponse: NextResponse.json({ error: "Team not found." }, { status: 404 }),
    };
  }

  const { data: myMembership } = await ctx.db
    .from("organization_team_members")
    .select("role")
    .eq("team_id", teamId)
    .eq("member_id", ctx.currentMember.id)
    .maybeSingle();

  const canManage =
    isOrgAdmin(ctx) ||
    team.created_by === ctx.currentMember.id ||
    myMembership?.role === "admin";

  if (!canManage) {
    return {
      team: null,
      errorResponse: NextResponse.json(
        { error: "Forbidden: Only team admins or organization admins can modify this team." },
        { status: 403 }
      ),
    };
  }

  return { team: team as OrganizationTeam, errorResponse: null };
}

// PATCH /api/organization/chat/teams/[teamId] - Update team metadata and/or members
export async function PATCH(
  request: Request,
  context: { params: Promise<{ teamId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { teamId } = await context.params;
    const trimmedId = teamId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
    }

    const { team, errorResponse: authErr } = await loadAuthorizedTeam(ctx, trimmedId);
    if (authErr || !team) return authErr!;

    const body = await request.json().catch(() => ({}));
    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.name === "string") {
      const cleanName = body.name.trim();
      if (!cleanName) {
        return NextResponse.json(
          { error: "Team name cannot be empty." },
          { status: 400 }
        );
      }
      if (cleanName.length > 60) {
        return NextResponse.json(
          { error: "Team name must be 60 characters or fewer." },
          { status: 400 }
        );
      }
      if (cleanName.toLowerCase() !== team.name.toLowerCase()) {
        const { data: dup } = await ctx.db
          .from("organization_teams")
          .select("id")
          .eq("organization_id", ctx.organizationId)
          .ilike("name", cleanName)
          .neq("id", trimmedId)
          .maybeSingle();
        if (dup) {
          return NextResponse.json(
            { error: `A team named "${cleanName}" already exists.` },
            { status: 409 }
          );
        }
      }
      updates.name = cleanName;
    }

    if (body.description !== undefined) {
      updates.description =
        typeof body.description === "string"
          ? body.description.trim() || null
          : null;
    }

    const { data: updatedTeam, error: updateErr } = await ctx.db
      .from("organization_teams")
      .update(updates)
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    if (Array.isArray(body.memberIds)) {
      const validIds = await filterActiveOrgMemberIds(
        ctx.db,
        ctx.organizationId,
        body.memberIds
      );
      const nextMemberIds = Array.from(new Set(validIds));

      const { data: existingRows } = await ctx.db
        .from("organization_team_members")
        .select("member_id, role")
        .eq("team_id", trimmedId);

      const existingRoleMap = new Map<string, "admin" | "member">(
        ((existingRows as Array<{ member_id: string; role: "admin" | "member" }>) ||
          []).map((r) => [r.member_id, r.role])
      );

      if (nextMemberIds.length > 0) {
        const hasAdmin = nextMemberIds.some(
          (id) => existingRoleMap.get(id) === "admin"
        );
        const upsertRows = nextMemberIds.map((memberId, index) => {
          const prevRole = existingRoleMap.get(memberId);
          const role: "admin" | "member" =
            prevRole === "admin"
              ? "admin"
              : !hasAdmin &&
                  (memberId === ctx.currentMember.id ||
                    (!nextMemberIds.includes(ctx.currentMember.id) && index === 0))
                ? "admin"
                : "member";
          return {
            team_id: trimmedId,
            organization_id: ctx.organizationId,
            member_id: memberId,
            role,
          };
        });

        await ctx.db
          .from("organization_team_members")
          .upsert(upsertRows, { onConflict: "team_id,member_id" });

        const toRemove = Array.from(existingRoleMap.keys()).filter(
          (id) => !nextMemberIds.includes(id)
        );
        if (toRemove.length > 0) {
          await ctx.db
            .from("organization_team_members")
            .delete()
            .eq("team_id", trimmedId)
            .in("member_id", toRemove);
        }
      } else {
        await ctx.db
          .from("organization_team_members")
          .delete()
          .eq("team_id", trimmedId);
      }
    }

    const [{ data: finalTeamMembers }, { data: profiles }] = await Promise.all([
      ctx.db
        .from("organization_team_members")
        .select("*")
        .eq("team_id", trimmedId),
      ctx.db
        .from("organization_members")
        .select(
          "id, email, display_name, avatar_url, job_title, presence_status, status"
        )
        .eq("organization_id", ctx.organizationId)
        .eq("status", "active"),
    ]);

    const profileMap = new Map<string, TeamMemberProfile>(
      ((profiles as TeamMemberProfile[]) || []).map((p) => [p.id, p])
    );

    const hydratedMembers: OrganizationTeamMember[] = (
      (finalTeamMembers as OrganizationTeamMember[]) || []
    )
      .filter((tm) => profileMap.has(tm.member_id))
      .map((tm) => ({
        ...tm,
        member: profileMap.get(tm.member_id) || null,
      }));

    const myMembership = hydratedMembers.find(
      (m) => m.member_id === ctx.currentMember.id
    );

    return NextResponse.json(
      {
        success: true,
        team: {
          ...updatedTeam,
          member_ids: hydratedMembers.map((m) => m.member_id),
          member_count: hydratedMembers.length,
          my_role: myMembership?.role ?? null,
          members: hydratedMembers,
        } satisfies OrganizationTeam,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update team";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/chat/teams/[teamId] - Delete a team (ungroups its channels)
export async function DELETE(
  request: Request,
  context: { params: Promise<{ teamId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { teamId } = await context.params;
    const trimmedId = teamId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid team ID." }, { status: 400 });
    }

    const { errorResponse: authErr } = await loadAuthorizedTeam(ctx, trimmedId);
    if (authErr) return authErr;

    await ctx.db
      .from("chat_channels")
      .update({ team_id: null })
      .eq("organization_id", ctx.organizationId)
      .eq("team_id", trimmedId);

    const { error: delErr } = await ctx.db
      .from("organization_teams")
      .delete()
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, deletedId: trimmedId }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete team";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
