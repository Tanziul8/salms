// Role-based access control (SRS 2.2, NFR-04).
// Every protected endpoint names the capability it needs. Which role has which
// capability is decided only here, so roles can change without touching routes.

const ROLES = { SUPER_ADMIN: "SUPER_ADMIN", LIBRARIAN: "LIBRARIAN", MEMBER: "MEMBER" };

const ALL_CAPABILITIES = [
  "users.view",
  "users.manage", // edit/deactivate members, create member accounts
  "registrations.approve",
  "roles.assign", // change roles, create librarians/admins
  "catalogue.manage",
  "circulation.manage",
  "digital.manage",
  "content.moderate", // publications + blog
  "reports.view",
  "settings.manage",
  "audit.view",
];

const ROLE_CAPABILITIES = {
  SUPER_ADMIN: [...ALL_CAPABILITIES],
  LIBRARIAN: [
    "users.view", "users.manage", "registrations.approve", "catalogue.manage", "circulation.manage",
    "digital.manage", "content.moderate", "reports.view",
  ],
  MEMBER: [],
};

function hasCapability(user, capability) {
  if (!user || user.status !== "ACTIVE") return false;
  return (ROLE_CAPABILITIES[user.role] || []).includes(capability);
}

function capabilitiesOf(user) {
  return user.status === "ACTIVE" ? [...(ROLE_CAPABILITIES[user.role] || [])].sort() : [];
}

const isActive = (user) => Boolean(user && user.status === "ACTIVE");

module.exports = { ROLES, ALL_CAPABILITIES, ROLE_CAPABILITIES, hasCapability, capabilitiesOf, isActive };
