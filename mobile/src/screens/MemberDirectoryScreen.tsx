import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { PresenceStatus } from "./ProfileEditScreen";
import {
  MobileSubscriptionSummary,
  SubscriptionSummaryCard,
} from "../components/SubscriptionSummaryCard";

export type MemberStatus = "active" | "invited" | "deactivated";
export type UserRole = "org_admin" | "manager" | "member";

export interface DirectoryMember {
  id: string;
  email: string;
  displayName: string;
  jobTitle?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  presenceStatus: PresenceStatus;
  status: MemberStatus;
  role: UserRole;
}

interface MemberDirectoryScreenProps {
  initialMembers?: DirectoryMember[];
  currentUserId?: string;
  currentUserRole?: UserRole;
  subscriptionSummary?: MobileSubscriptionSummary;
  onUpdateRole?: (memberId: string, newRole: UserRole) => Promise<void>;
  onToggleStatus?: (memberId: string, newStatus: MemberStatus) => Promise<void>;
  onRemoveMember?: (memberId: string) => Promise<void>;
  onAddMember?: (data: { email: string; role: UserRole; displayName?: string }) => Promise<void>;
  onClose?: () => void;
}

const PRESENCE_COLORS: Record<PresenceStatus, string> = {
  available: "#10B981", // Emerald
  busy: "#F59E0B",      // Amber
  in_meeting: "#6366F1",// Indigo
  offline: "#94A3B8",   // Slate
};

const DEFAULT_MEMBERS: DirectoryMember[] = [
  {
    id: "m-1",
    email: "admin@company.com",
    displayName: "Elena Vance",
    jobTitle: "VP of Engineering & Security",
    phone: "+1 555-0100",
    avatarUrl: null,
    presenceStatus: "available",
    status: "active",
    role: "org_admin",
  },
  {
    id: "m-2",
    email: "marcus@company.com",
    displayName: "Marcus Brody",
    jobTitle: "Security Lead",
    phone: "+1 555-0101",
    avatarUrl: null,
    presenceStatus: "busy",
    status: "active",
    role: "manager",
  },
  {
    id: "m-3",
    email: "clara@company.com",
    displayName: "Clara Oswald",
    jobTitle: "Software Engineer",
    phone: "+1 555-0102",
    avatarUrl: null,
    presenceStatus: "in_meeting",
    status: "active",
    role: "member",
  },
];

export const MemberDirectoryScreen: React.FC<MemberDirectoryScreenProps> = ({
  initialMembers = DEFAULT_MEMBERS,
  currentUserId = "m-1",
  currentUserRole,
  subscriptionSummary,
  onUpdateRole,
  onToggleStatus,
  onRemoveMember,
  onAddMember,
  onClose,
}) => {
  const [members, setMembers] = useState<DirectoryMember[]>(initialMembers);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const resolvedUserRole: UserRole =
    currentUserRole ||
    members.find((m) => m.id === currentUserId)?.role ||
    "member";

  const activeSeatCount = members.filter((m) => m.status === "active").length;
  const invitedSeatCount = members.filter((m) => m.status === "invited").length;
  const effectiveSubscriptionSummary: MobileSubscriptionSummary = subscriptionSummary || {
    planName: "Starter",
    billingCycle: "monthly",
    status: "active",
    renewalDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    usedSeats: activeSeatCount + invitedSeatCount,
    seatLimit: 10,
    activeCount: activeSeatCount,
    invitedCount: invitedSeatCount,
  };

  // Role selector modal state
  const [selectedMemberForRole, setSelectedMemberForRole] = useState<DirectoryMember | null>(null);

  // Count active Organization Admins
  const activeAdminCount = members.filter(
    (m) => m.role === "org_admin" && m.status === "active"
  ).length;

  const isSoleActiveAdmin = (member: DirectoryMember) => {
    return member.role === "org_admin" && member.status === "active" && activeAdminCount <= 1;
  };

  // Handle Role Change
  const handleRoleSelect = async (newRole: UserRole) => {
    if (!selectedMemberForRole) return;
    const target = selectedMemberForRole;
    setSelectedMemberForRole(null);

    if (target.role === newRole) return;

    if (isSoleActiveAdmin(target) && newRole !== "org_admin") {
      Alert.alert(
        "Protection Error",
        "Cannot remove, deactivate, or demote the last active Organization Admin."
      );
      return;
    }

    setLoadingId(target.id);
    try {
      if (onUpdateRole) {
        await onUpdateRole(target.id, newRole);
      }
      setMembers((prev) =>
        prev.map((m) => (m.id === target.id ? { ...m, role: newRole } : m))
      );
      Alert.alert("Success", `Role updated to ${newRole.replace("_", " ")}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to change role.";
      Alert.alert("Error", msg);
    } finally {
      setLoadingId(null);
    }
  };

  // Handle Status Toggle (Deactivate / Reactivate)
  const handleToggleStatus = (member: DirectoryMember) => {
    if (isSoleActiveAdmin(member) && member.status === "active") {
      Alert.alert(
        "Protection Error",
        "Cannot remove, deactivate, or demote the last active Organization Admin."
      );
      return;
    }

    const newStatus: MemberStatus =
      member.status === "active" ? "deactivated" : "active";
    const actionLabel = newStatus === "deactivated" ? "Deactivate" : "Reactivate";

    Alert.alert(
      `${actionLabel} Account`,
      newStatus === "deactivated"
        ? `Are you sure you want to deactivate ${member.email}? Their active session will be immediately revoked.`
        : `Reactivate access for ${member.email}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: actionLabel,
          style: newStatus === "deactivated" ? "destructive" : "default",
          onPress: async () => {
            setLoadingId(member.id);
            try {
              if (onToggleStatus) {
                await onToggleStatus(member.id, newStatus);
              }
              setMembers((prev) =>
                prev.map((m) =>
                  m.id === member.id ? { ...m, status: newStatus } : m
                )
              );
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : "Status update failed.";
              Alert.alert("Error", msg);
            } finally {
              setLoadingId(null);
            }
          },
        },
      ]
    );
  };

  // Handle Remove Employee
  const handleRemove = (member: DirectoryMember) => {
    if (isSoleActiveAdmin(member)) {
      Alert.alert(
        "Protection Error",
        "Cannot remove, deactivate, or demote the last active Organization Admin."
      );
      return;
    }

    Alert.alert(
      "Confirm Removal",
      `Are you sure you want to permanently remove ${member.displayName || member.email}? This will revoke all sessions immediately.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            setLoadingId(member.id);
            try {
              if (onRemoveMember) {
                await onRemoveMember(member.id);
              }
              setMembers((prev) => prev.filter((m) => m.id !== member.id));
              Alert.alert("Removed", "Employee account has been deleted.");
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : "Removal failed.";
              Alert.alert("Error", msg);
            } finally {
              setLoadingId(null);
            }
          },
        },
      ]
    );
  };

  // Filtered list
  const filtered = members.filter((m) => {
    const q = searchQuery.toLowerCase();
    return (
      m.email.toLowerCase().includes(q) ||
      m.displayName.toLowerCase().includes(q) ||
      (m.jobTitle && m.jobTitle.toLowerCase().includes(q))
    );
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerBrand}>TravLume Connect</Text>
          <Text style={styles.headerTitle}>Member Directory</Text>
        </View>
        {onClose && (
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeBtnText}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search employees by name, email, or role..."
          placeholderTextColor="#94A3B8"
          style={styles.searchInput}
        />
      </View>

      {/* Read-only Plan & Seat Summary Card (org_admin only) */}
      <SubscriptionSummaryCard
        userRole={resolvedUserRole}
        summary={effectiveSubscriptionSummary}
      />

      {/* Directory FlatList */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const isSole = isSoleActiveAdmin(item);
          const isUpdating = loadingId === item.id;
          const presenceColor = PRESENCE_COLORS[item.presenceStatus] || "#94A3B8";

          return (
            <View style={styles.memberCard}>
              <View style={styles.cardTopRow}>
                {/* Avatar with Presence Indicator */}
                <View style={styles.avatarContainer}>
                  {item.avatarUrl ? (
                    <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatarFallback}>
                      <Text style={styles.avatarFallbackText}>
                        {(item.displayName || item.email).charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View
                    style={[styles.presenceDot, { backgroundColor: presenceColor }]}
                  />
                </View>

                {/* Info */}
                <View style={styles.infoCol}>
                  <Text style={styles.displayName}>{item.displayName}</Text>
                  <Text style={styles.emailText}>{item.email}</Text>
                  {item.jobTitle ? (
                    <Text style={styles.jobTitleText}>{item.jobTitle}</Text>
                  ) : null}
                </View>

                {/* Status Badges */}
                <View style={styles.badgeCol}>
                  <View
                    style={[
                      styles.statusBadge,
                      item.status === "active"
                        ? styles.statusActive
                        : item.status === "invited"
                        ? styles.statusInvited
                        : styles.statusDeactivated,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        item.status === "active"
                          ? styles.statusActiveText
                          : item.status === "invited"
                          ? styles.statusInvitedText
                          : styles.statusDeactivatedText,
                      ]}
                    >
                      {item.status.toUpperCase()}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => setSelectedMemberForRole(item)}
                    style={styles.roleBadge}
                  >
                    <Text style={styles.roleText}>
                      {item.role.replace("_", " ").toUpperCase()} ▾
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Sole Admin Alert Notice */}
              {isSole && (
                <View style={styles.soleNotice}>
                  <Text style={styles.soleNoticeText}>
                    ⚠️ Sole Organization Admin (actions protected)
                  </Text>
                </View>
              )}

              {/* Action Buttons */}
              <View style={styles.actionRow}>
                {isUpdating ? (
                  <ActivityIndicator size="small" color="#243354" />
                ) : (
                  <>
                    <TouchableOpacity
                      onPress={() => handleToggleStatus(item)}
                      disabled={isSole}
                      style={[
                        styles.actionBtn,
                        item.status === "active"
                          ? styles.deactivateBtn
                          : styles.reactivateBtn,
                        isSole && styles.btnDisabled,
                      ]}
                    >
                      <Text
                        style={[
                          styles.actionBtnText,
                          item.status === "active"
                            ? styles.deactivateText
                            : styles.reactivateText,
                        ]}
                      >
                        {item.status === "active" ? "Deactivate" : "Reactivate"}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleRemove(item)}
                      disabled={isSole}
                      style={[styles.actionBtn, styles.removeBtn, isSole && styles.btnDisabled]}
                    >
                      <Text style={styles.removeText}>Remove</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        }}
      />

      {/* Role Selection Modal */}
      <Modal
        visible={Boolean(selectedMemberForRole)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedMemberForRole(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setSelectedMemberForRole(null)}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Member Role</Text>
            <Text style={styles.modalSubtitle}>
              Assign access permissions for {selectedMemberForRole?.email}
            </Text>

            {(["org_admin", "manager", "member"] as UserRole[]).map((role) => (
              <TouchableOpacity
                key={role}
                onPress={() => handleRoleSelect(role)}
                style={styles.modalRoleOption}
              >
                <Text style={styles.modalRoleLabel}>
                  {role === "org_admin"
                    ? "Organization Admin (Full Access)"
                    : role === "manager"
                    ? "Manager (Department Lead)"
                    : "Member (Standard Access)"}
                </Text>
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              onPress={() => setSelectedMemberForRole(null)}
              style={styles.modalCancelBtn}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8FAFC", // TravLume Canvas
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  headerBrand: {
    fontSize: 11,
    fontWeight: "700",
    color: "#D9B68F",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#243354",
  },
  closeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#243354",
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  searchInput: {
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
    color: "#0F172A",
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  memberCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 12,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  avatarContainer: {
    position: "relative",
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 12,
  },
  avatarFallback: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: "#243354",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarFallbackText: {
    fontSize: 18,
    fontWeight: "800",
    color: "#D9B68F",
  },
  presenceDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  displayName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#0F172A",
  },
  emailText: {
    fontSize: 11,
    color: "#64748B",
  },
  jobTitleText: {
    fontSize: 11,
    fontWeight: "500",
    color: "#475569",
    marginTop: 2,
  },
  badgeCol: {
    alignItems: "flex-end",
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusActive: {
    backgroundColor: "#ECFDF5",
  },
  statusInvited: {
    backgroundColor: "#FEF3C7",
  },
  statusDeactivated: {
    backgroundColor: "#FEF2F2",
  },
  statusText: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  statusActiveText: {
    color: "#059669",
  },
  statusInvitedText: {
    color: "#D97706",
  },
  statusDeactivatedText: {
    color: "#DC2626",
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  roleText: {
    fontSize: 9,
    fontWeight: "700",
    color: "#243354",
  },
  soleNotice: {
    backgroundColor: "#FFFBEB",
    padding: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  soleNoticeText: {
    fontSize: 11,
    color: "#B45309",
    fontWeight: "600",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 10,
  },
  actionBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  deactivateBtn: {
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  deactivateText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
  },
  reactivateBtn: {
    borderColor: "#A7F3D0",
    backgroundColor: "#ECFDF5",
  },
  reactivateText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#059669",
  },
  removeBtn: {
    borderColor: "#FECACA",
    backgroundColor: "#FEF2F2",
  },
  removeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#DC2626",
  },
  btnDisabled: {
    opacity: 0.4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    width: "100%",
    maxWidth: 360,
    gap: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#243354",
  },
  modalSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 6,
  },
  modalRoleOption: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  modalRoleLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#1E293B",
  },
  modalCancelBtn: {
    marginTop: 6,
    paddingVertical: 10,
    alignItems: "center",
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748B",
  },
});
