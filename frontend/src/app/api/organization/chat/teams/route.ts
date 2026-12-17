import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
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

// GET /api/organization/chat/teams - List teams & members for the caller's organization
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { data: teamsData, error: teamsErr } = await ctx.db
      .from("organization_teams")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .order("name", { ascending: true });

    if (teamsErr) {
      if (isMissingTableError(teamsErr)) {
        return missingTableResponse("organization_teams");
      }
      return NextResponse.json({ error: teamsErr.message }, { status: 500 });
    }

    const teamsList = (teamsData as OrganizationTeam[]) || [];
    const teamIds = teamsList.map((t) => t.id);

    if (teamIds.length === 0) {
      return NextResponse.json(
        {
          success: true,
          teams: [],
          currentMemberId: ctx.currentMember.id,
          isOrgAdmin: isOrgAdmin(ctx),
        },
        { status: 200 }
      );
    }

    const [{ data: tmData, error: tmErr }, { data: membersData }] =
      await Promise.all([
        ctx.db
          .from("organization_team_members")
          .select("*")
          .eq("organization_id", ctx.organizationId)
          .in("team_id", teamIds),
        ctx.db
          .from("organization_members")
          .select(
            "id, email, display_name, avatar_url, job_title, presence_status, status"
          )
          .eq("organization_id", ctx.organizationId)
          .eq("status", "active"),
      ]);

    if (tmErr) {
      if (isMissingTableError(tmErr)) {
        return missingTableResponse("organization_team_members");
      }
      return NextResponse.json({ error: tmErr.message }, { status: 500 });
    }

    const memberMap = new Map<string, TeamMemberProfile>(
      ((membersData as TeamMemberProfile[]) || []).map((m) => [m.id, m])
    );

    const membersByTeam = new Map<string, OrganizationTeamMember[]>();
    for (const row of (tmData as OrganizationTeamMember[]) || []) {
      const profile = memberMap.get(row.member_id) || null;
      if (!profile) continue;
      if (!membersByTeam.has(row.team_id)) {
        membersByTeam.set(row.team_id, []);
      }
      membersByTeam.get(row.team_id)!.push({
        ...row,
        member: profile,
      });
    }

    const hydratedTeams: OrganizationTeam[] = teamsList.map((team) => {
      const teamMembers = membersByTeam.get(team.id) || [];
      const myMembership = teamMembers.find(
        (m) => m.member_id === ctx.currentMember.id
      );
      return {
        ...team,
        member_ids: teamMembers.map((m) => m.member_id),
        member_count: teamMembers.length,
        my_role: myMembership?.role ?? null,
        members: teamMembers,
      };
    });

    return NextResponse.json(
      {
        success: true,
        teams: hydratedTeams,
        currentMemberId: ctx.currentMember.id,
        isOrgAdmin: isOrgAdmin(ctx),
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load teams";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/chat/teams - Create a new Team and assign active org members
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() : "";

    if (!name) {
      return NextResponse.json(
        { error: "Team name is required." },
        { status: 400 }
      );
    }

    if (name.length > 60) {
      return NextResponse.json(
        { error: "Team name must be 60 characters or fewer." },
        { status: 400 }
      );
    }

    const { data: existingTeam, error: dupErr } = await ctx.db
      .from("organization_teams")
      .select("id")
      .eq("organization_id", ctx.organizationId)
      .ilike("name", name)
      .maybeSingle();

    if (dupErr && isMissingTableError(dupErr)) {
      return missingTableResponse("organization_teams");
    }

    if (existingTeam) {
      return NextResponse.json(
        { error: `A team named "${name}" already exists.` },
        { status: 409 }
      );
    }

    const requestedIds = Array.isArray(body.memberIds) ? body.memberIds : [];
    const validIds = await filterActiveOrgMemberIds(
      ctx.db,
      ctx.organizationId,
      requestedIds
    );
    const memberIds = Array.from(new Set([ctx.currentMember.id, ...validIds]));

    const now = new Date().toISOString();
    const { data: createdTeam, error: createErr } = await ctx.db
      .from("organization_teams")
      .insert({
        organization_id: ctx.organizationId,
        name,
        description: description || null,
        created_by: ctx.currentMember.id,
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();

    if (createErr) {
      if (isMissingTableError(createErr)) {
        return missingTableResponse("organization_teams");
      }
      return NextResponse.json({ error: createErr.message }, { status: 500 });
    }

    const membershipRows = memberIds.map((memberId) => ({
      team_id: createdTeam.id,
      organization_id: ctx.organizationId,
      member_id: memberId,
      role: memberId === ctx.currentMember.id ? "admin" : "member",
    }));

    const { data: insertedMembers, error: memErr } = await ctx.db
      .from("organization_team_members")
      .upsert(membershipRows, { onConflict: "team_id,member_id" })
      .select("*");

    if (memErr && isMissingTableError(memErr)) {
      return missingTableResponse("organization_team_members");
    }

    const { data: memberProfiles } = await ctx.db
      .from("organization_members")
      .select(
        "id, email, display_name, avatar_url, job_title, presence_status, status"
      )
      .eq("organization_id", ctx.organizationId)
      .in("id", memberIds);

    const profileMap = new Map<string, TeamMemberProfile>(
      ((memberProfiles as TeamMemberProfile[]) || []).map((m) => [m.id, m])
    );

    const hydratedMembers: OrganizationTeamMember[] = (
      (insertedMembers as OrganizationTeamMember[]) || []
    ).map((tm) => ({
      ...tm,
      member: profileMap.get(tm.member_id) || null,
    }));

    return NextResponse.json(
      {
        success: true,
        team: {
          ...createdTeam,
          member_ids: memberIds,
          member_count: memberIds.length,
          my_role: "admin",
          members: hydratedMembers,
        } satisfies OrganizationTeam,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to create team";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
