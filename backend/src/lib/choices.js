// Fixed lists of values (enums) and their display labels.

const choices = (obj) => ({ values: Object.keys(obj), label: (v) => obj[v] ?? v, map: obj });

module.exports = {
  Role: choices({ SUPER_ADMIN: "Super Administrator", LIBRARIAN: "Librarian", MEMBER: "Member" }),
  UserStatus: choices({
    PENDING: "Pending approval", CORRECTION_REQUESTED: "Correction requested", ACTIVE: "Active",
    REJECTED: "Rejected", DEACTIVATED: "Deactivated",
  }),
  MemberType: choices({ STUDENT: "Student", FACULTY: "Faculty", RESEARCHER: "Researcher", STAFF: "Staff" }),
  CopyStatus: choices({
    AVAILABLE: "Available", BORROWED: "Borrowed", RESERVED: "Reserved (on hold)", LOST: "Lost", DAMAGED: "Damaged", ARCHIVED: "Archived",
  }),
  LoanStatus: choices({ ACTIVE: "Active", RETURNED: "Returned", LOST: "Lost" }),
  ReservationStatus: choices({ WAITING: "Waiting", READY: "Ready for pickup", FULFILLED: "Fulfilled", CANCELLED: "Cancelled", EXPIRED: "Expired" }),
  NotificationType: choices({
    ACCOUNT: "Account", LOAN: "Loan", DUE_REMINDER: "Due reminder", OVERDUE: "Overdue", RESERVATION: "Reservation",
    PUBLICATION: "Publication", BLOG: "Blog", SYSTEM: "System",
  }),
  ResourceType: choices({ EBOOK: "E-book", ARTICLE: "Article", THESIS: "Thesis", REPORT: "Report", LEARNING: "Learning material", OTHER: "Other" }),
  Access: choices({ PUBLIC: "Public (anyone)", INSTITUTION: "Institution members only", RESTRICTED: "Restricted (selected member types)" }),
  PubStatus: choices({
    DRAFT: "Draft", SUBMITTED: "Submitted", UNDER_REVIEW: "Under review", REVISION_REQUESTED: "Revision requested",
    APPROVED: "Approved", REJECTED: "Rejected", PUBLISHED: "Published",
  }),
  PubVisibility: choices({ PUBLIC: "Public", INSTITUTION: "Institution members only" }),
  PubKind: choices({ ARTICLE: "Journal/conference article", THESIS: "Thesis/dissertation", PROJECT: "Project report", PAPER: "Student paper", OTHER: "Other" }),
  BlogStatus: choices({ DRAFT: "Draft", SUBMITTED: "Submitted", PUBLISHED: "Published", REJECTED: "Rejected", ARCHIVED: "Archived" }),
  BlogCategory: choices({ EDUCATIONAL: "Educational article", STORY: "Story", BOOK_REVIEW: "Book review", NEWS: "Library news", OTHER: "Other" }),
};
