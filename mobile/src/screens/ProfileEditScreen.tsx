import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

export type PresenceStatus = "available" | "busy" | "in_meeting" | "offline";

export interface ProfileData {
  id: string;
  email: string;
  displayName: string;
  jobTitle: string;
  phone: string;
  avatarUrl?: string | null;
  presenceStatus: PresenceStatus;
  role: "org_admin" | "manager" | "member";
}

interface ProfileEditScreenProps {
  initialProfile?: ProfileData;
  onSave?: (updated: Partial<ProfileData>) => Promise<void>;
  onPickAvatar?: () => Promise<string | null>;
  onClose?: () => void;
}

const PRESENCE_OPTIONS: {
  value: PresenceStatus;
  label: string;
  description: string;
  color: string;
}[] = [
  {
    value: "available",
    label: "Available",
    description: "Active & ready to collaborate",
    color: "#10B981", // Emerald
  },
  {
    value: "busy",
    label: "Busy",
    description: "Focusing, do not disturb",
    color: "#F59E0B", // Amber
  },
  {
    value: "in_meeting",
    label: "In a Meeting",
    description: "In audio/video call",
    color: "#6366F1", // Indigo
  },
  {
    value: "offline",
    label: "Offline",
    description: "Away from workspace",
    color: "#94A3B8", // Slate
  },
];

export const ProfileEditScreen: React.FC<ProfileEditScreenProps> = ({
  initialProfile = {
    id: "usr-1",
    email: "employee@travlume.com",
    displayName: "Alex Rivera",
    jobTitle: "Senior Security Engineer",
    phone: "+1 (555) 019-2834",
    avatarUrl: null,
    presenceStatus: "available",
    role: "member",
  },
  onSave,
  onPickAvatar,
  onClose,
}) => {
  const [displayName, setDisplayName] = useState(initialProfile.displayName);
  const [jobTitle, setJobTitle] = useState(initialProfile.jobTitle);
  const [phone, setPhone] = useState(initialProfile.phone);
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>(
    initialProfile.presenceStatus
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    initialProfile.avatarUrl || null
  );
  const [saving, setSaving] = useState(false);

  const handleAvatarPicker = async () => {
    try {
      if (onPickAvatar) {
        const picked = await onPickAvatar();
        if (picked) setAvatarUrl(picked);
      } else {
        Alert.alert(
          "Photo Picker",
          "Select a photo from your gallery (PNG, JPEG, WebP, max 5MB).",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Use Sample Photo",
              onPress: () =>
                setAvatarUrl("https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200"),
            },
            {
              text: "Remove Photo",
              style: "destructive",
              onPress: () => setAvatarUrl(null),
            },
          ]
        );
      }
    } catch {
      Alert.alert("Error", "Could not select avatar photo.");
    }
  };

  const handleSave = async () => {
    if (!displayName.trim()) {
      Alert.alert("Validation", "Display Name is required.");
      return;
    }

    setSaving(true);
    try {
      if (onSave) {
        await onSave({
          displayName: displayName.trim(),
          jobTitle: jobTitle.trim(),
          phone: phone.trim(),
          presenceStatus,
          avatarUrl,
        });
      }
      Alert.alert("Success", "Your profile and presence status have been saved.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save profile.";
      Alert.alert("Error", msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardContainer}
      >
        {/* Screen Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.headerBrand}>TravLume Connect</Text>
            <Text style={styles.headerTitle}>Edit Profile</Text>
          </View>
          {onClose && (
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeBtnText}>Done</Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* Avatar Section */}
          <View style={styles.card}>
            <View style={styles.avatarRow}>
              <TouchableOpacity
                onPress={handleAvatarPicker}
                activeOpacity={0.8}
                style={styles.avatarWrapper}
              >
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
                ) : (
                  <View style={styles.avatarFallback}>
                    <Text style={styles.avatarFallbackText}>
                      {(displayName || initialProfile.email).charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={styles.cameraBadge}>
                  <Text style={styles.cameraIcon}>📷</Text>
                </View>
              </TouchableOpacity>

              <View style={styles.avatarMeta}>
                <Text style={styles.avatarTitle}>Profile Photo</Text>
                <Text style={styles.avatarSubtitle}>
                  PNG, JPG, or WebP up to 5MB. Visible to colleagues across channels.
                </Text>
                <TouchableOpacity onPress={handleAvatarPicker} style={styles.changePhotoBtn}>
                  <Text style={styles.changePhotoBtnText}>Change Photo</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Identity & Contact Info */}
          <View style={styles.card}>
            <Text style={styles.cardSectionTitle}>Personal Information</Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>DISPLAY NAME *</Text>
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="e.g. Alex Rivera"
                placeholderTextColor="#94A3B8"
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>ORGANIZATION EMAIL</Text>
              <TextInput
                value={initialProfile.email}
                editable={false}
                style={[styles.input, styles.inputDisabled]}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>JOB TITLE</Text>
              <TextInput
                value={jobTitle}
                onChangeText={setJobTitle}
                placeholder="e.g. Senior Security Engineer"
                placeholderTextColor="#94A3B8"
                style={styles.input}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>PHONE / DIRECT CONTACT</Text>
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="e.g. +1 (555) 019-2834"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                style={styles.input}
              />
            </View>
          </View>

          {/* Presence Selector */}
          <View style={styles.card}>
            <Text style={styles.cardSectionTitle}>Manual Presence Override</Text>
            <Text style={styles.cardSectionSubtitle}>
              Select your status shown across channels, rosters, and live meetings.
            </Text>

            <View style={styles.presenceList}>
              {PRESENCE_OPTIONS.map((opt) => {
                const selected = presenceStatus === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    activeOpacity={0.7}
                    onPress={() => setPresenceStatus(opt.value)}
                    style={[
                      styles.presenceOption,
                      selected && styles.presenceOptionSelected,
                    ]}
                  >
                    <View
                      style={[
                        styles.presenceDot,
                        { backgroundColor: opt.color },
                      ]}
                    />
                    <View style={styles.presenceTextContainer}>
                      <Text
                        style={[
                          styles.presenceLabel,
                          selected && styles.presenceLabelSelected,
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text style={styles.presenceDesc}>{opt.description}</Text>
                    </View>
                    {selected && (
                      <View style={styles.selectedCheck}>
                        <Text style={styles.selectedCheckText}>✓</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Save Action Button */}
          <TouchableOpacity
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.8}
            style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          >
            {saving ? (
              <ActivityIndicator color="#D9B68F" />
            ) : (
              <Text style={styles.saveBtnText}>Save Profile Changes</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8FAFC", // TravLume Canvas
  },
  keyboardContainer: {
    flex: 1,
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
    color: "#D9B68F", // TravLume Sand/Tan
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#243354", // TravLume Slate Blue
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
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#243354",
    marginBottom: 4,
  },
  cardSectionSubtitle: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 14,
  },
  avatarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  avatarWrapper: {
    position: "relative",
  },
  avatarImage: {
    width: 76,
    height: 76,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#E2E8F0",
  },
  avatarFallback: {
    width: 76,
    height: 76,
    borderRadius: 16,
    backgroundColor: "#243354",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarFallbackText: {
    fontSize: 28,
    fontWeight: "800",
    color: "#D9B68F",
  },
  cameraBadge: {
    position: "absolute",
    bottom: -4,
    right: -4,
    backgroundColor: "#243354",
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  cameraIcon: {
    fontSize: 11,
  },
  avatarMeta: {
    flex: 1,
    gap: 4,
  },
  avatarTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: "#243354",
  },
  avatarSubtitle: {
    fontSize: 11,
    color: "#64748B",
    lineHeight: 15,
  },
  changePhotoBtn: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  changePhotoBtnText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#243354",
  },
  inputGroup: {
    marginTop: 12,
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#475569",
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  inputDisabled: {
    backgroundColor: "#F8FAFC",
    color: "#94A3B8",
  },
  presenceList: {
    gap: 10,
  },
  presenceOption: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    gap: 12,
  },
  presenceOptionSelected: {
    borderColor: "#243354",
    backgroundColor: "rgba(36, 51, 84, 0.04)",
  },
  presenceDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  presenceTextContainer: {
    flex: 1,
  },
  presenceLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1E293B",
  },
  presenceLabelSelected: {
    color: "#243354",
  },
  presenceDesc: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 1,
  },
  selectedCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#243354",
    alignItems: "center",
    justifyContent: "center",
  },
  selectedCheckText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "bold",
  },
  saveBtn: {
    backgroundColor: "#243354",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#243354",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 2,
    marginTop: 8,
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
