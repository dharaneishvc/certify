/** The signed-in person. email is their primary email. */
export type User = { id: number; name: string; email: string; platformAdmin: boolean; via: "code" | "sso" | "sample" };

/** What every save returns to the form. */
export type Result = { ok?: string; error?: string; warnings?: string[] };

export type Role = "viewer" | "issuer" | "admin";
/** In rising order: each role can do what the ones before it can. */
export const ROLES: Role[] = ["viewer", "issuer", "admin"];
export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", issuer: "Issuer", viewer: "Viewer" };

export const ORG_KINDS = [
  "Company", "College or university", "School", "Department", "Club or society",
  "Training provider", "Non-profit", "Government", "Event", "Other",
] as const;

export type Visibility = "profile" | "link" | "private";
export const VISIBILITY_LABEL: Record<Visibility, string> = {
  profile: "On my profile",
  link: "Anyone with the link",
  private: "Only me",
};

/** Exactly what is signed. Never change a field's meaning: old certificates must keep verifying. */
export type Doc = {
  v: 1;
  id: string;
  title: string;
  body: string;
  accent?: string; // the first certificates were signed without it
  recipient: { name: string; emailHash: string };
  fields: { label: string; value: string }[];
  issuer: { id: number; name: string; within: string | null; domain: string | null };
  issuedOn: string;
  expiresOn: string | null;
  signatories: { name: string; title: string }[];
  key: number;
};

export type State = "valid" | "expired" | "revoked" | "invalid";
