import React from "react";
import { StyleSheet, Text, View } from "react-native";

export type MobileUserRole = "org_admin" | "manager" | "member";

export interface MobileSubscriptionSummary {
  planName: string;
  billingCycle: "monthly" | "annual";
  status: "active" | "trialing" | "past_due" | "canceled";
  renewalDate: string;
  usedSeats: number;
  seatLimit: number;
  activeCount: number;
  invitedCount: number;
}

interface SubscriptionSummaryCardProps {
  userRole: MobileUserRole;
  summary: MobileSubscriptionSummary;
}

function formatRenewalDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Read-only subscription plan & seat usage summary card for org_admin on mobile.
 * Hidden for manager and member roles.
 */
export const SubscriptionSummaryCard: React.FC<SubscriptionSummaryCardProps> = ({
  userRole,
  summary,
}) => {
  if (userRole !== "org_admin") {
    return null;
  }

  const ratio =
    summary.seatLimit > 0
      ? Math.min(1, summary.usedSeats / summary.seatLimit)
      : 0;
  const percent = Math.round(ratio * 100);
  const isLimitReached = summary.usedSeats >= summary.seatLimit;
  const barColor = isLimitReached
    ? "#EF4444"
    : percent >= 80
    ? "#F59E0B"
    : "#10B981";

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.topRow}>
        <View>
          <Text style={styles.eyebrow}>SUBSCRIPTION &amp; SEATS (READ-ONLY)</Text>
          <Text style={styles.planTitle}>{summary.planName} Plan</Text>
        </View>

        <View style={styles.statusBadge}>
          <View style={styles.statusDot} />
          <Text style={styles.statusText}>{summary.status.toUpperCase()}</Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.metaPill}>
          <Text style={styles.metaLabel}>CYCLE</Text>
          <Text style={styles.metaValue}>
            {summary.billingCycle === "annual" ? "Annual" : "Monthly"}
          </Text>
        </View>

        <View style={styles.metaPill}>
          <Text style={styles.metaLabel}>RENEWS</Text>
          <Text style={styles.metaValue}>
            {formatRenewalDate(summary.renewalDate)}
          </Text>
        </View>

        <View style={styles.metaPill}>
          <Text style={styles.metaLabel}>SEATS</Text>
          <Text style={styles.metaValue}>
            {summary.usedSeats} / {summary.seatLimit}
          </Text>
        </View>
      </View>

      <View style={styles.progressSection}>
        <View style={styles.progressHeader}>
          <Text style={styles.progressLabel}>
            {summary.activeCount} active + {summary.invitedCount} invited
          </Text>
          <Text style={styles.progressPercent}>{percent}%</Text>
        </View>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${percent}%`, backgroundColor: barColor },
            ]}
          />
        </View>
      </View>

      {isLimitReached && (
        <View style={styles.limitBanner}>
          <Text style={styles.limitBannerText}>
            Seat limit reached. Upgrade your plan or deactivate unused accounts on
            the web portal before inviting new members.
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 10,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  eyebrow: {
    fontSize: 9,
    fontWeight: "800",
    color: "#64748B",
    letterSpacing: 0.6,
  },
  planTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#243354",
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#10B981",
  },
  statusText: {
    fontSize: 9,
    fontWeight: "800",
    color: "#059669",
  },
  metaRow: {
    flexDirection: "row",
    gap: 8,
  },
  metaPill: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  metaLabel: {
    fontSize: 9,
    fontWeight: "700",
    color: "#64748B",
  },
  metaValue: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0F172A",
    marginTop: 2,
  },
  progressSection: {
    gap: 5,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressLabel: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "600",
  },
  progressPercent: {
    fontSize: 11,
    color: "#243354",
    fontWeight: "800",
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 4,
  },
  limitBanner: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 10,
    padding: 8,
  },
  limitBannerText: {
    fontSize: 11,
    color: "#B91C1C",
    fontWeight: "600",
  },
});
