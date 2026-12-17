import { profileFile, selectedProfile } from "./profiles.js";

const profile = selectedProfile;
const baseFile = profile?.north
  ? new URL("../costa-rica/jeudy-mora/config/app.js?v=1.0.0", import.meta.url)
  : profileFile("app.js?v=1.0.0");
const { APP_CONFIG: base } = await import(baseFile);
export const APP_CONFIG = profile.north ? {
  ...base,
  storageScope: `field-cac-${profile.id}-v1`,
  technicianId: `tech-cac-${profile.id}`,
  defaultCrop: profile.cropId,
  allowedCrops: [profile.cropId]
} : base;
