// Initial SALMS schema. Works on PostgreSQL and MySQL 8.
// Run with:  npm run migrate

/** Timestamps: time-zone aware in PostgreSQL, UTC DATETIME in MySQL. */
function ts(knex, t, name) {
  return knex.client.config.client === "pg" ? t.timestamp(name, { useTz: true }) : t.datetime(name, { precision: 3 });
}

exports.up = async function (knex) {
  const now = knex.fn.now();

  // ---------------------------------------------------------------- users & access
  await knex.schema.createTable("users", (t) => {
    t.increments("id");
    t.string("email", 254).notNullable().unique();
    t.string("password", 128).notNullable().defaultTo("");
    t.string("full_name", 150).notNullable();
    t.string("institutional_id", 50).notNullable().unique();
    t.string("department", 120).notNullable().defaultTo("");
    t.string("phone", 30).notNullable().defaultTo("");
    t.string("member_type", 20).notNullable().defaultTo("STUDENT");
    t.string("role", 20).notNullable().defaultTo("MEMBER").index();
    t.string("status", 24).notNullable().defaultTo("PENDING").index();
    t.text("status_note");
    t.string("library_id", 30).unique();
    ts(knex, t, "approved_at");
    t.integer("approved_by_id").unsigned().references("users.id").onDelete("SET NULL");
    ts(knex, t, "date_joined").notNullable().defaultTo(now);
    ts(knex, t, "last_login");
  });

  await knex.schema.createTable("qr_tokens", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    t.string("token", 64).notNullable().unique();
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    ts(knex, t, "revoked_at");
    t.string("revoke_reason", 200).notNullable().defaultTo("");
  });

  await knex.schema.createTable("user_preferences", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().unique().references("users.id").onDelete("CASCADE");
    t.string("preferred_subjects", 300).notNullable().defaultTo("");
    t.string("interests", 300).notNullable().defaultTo("");
    t.string("language", 20).notNullable().defaultTo("en");
    t.boolean("use_for_ai").notNullable().defaultTo(true);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
  });

  // Refresh tokens can be revoked (logout, rotation).
  await knex.schema.createTable("refresh_tokens", (t) => {
    t.string("jti", 64).primary();
    t.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    ts(knex, t, "expires_at").notNullable();
    ts(knex, t, "revoked_at");
  });

  // ---------------------------------------------------------------- core
  await knex.schema.createTable("audit_logs", (t) => {
    t.increments("id");
    t.integer("actor_id").unsigned().references("users.id").onDelete("SET NULL");
    t.string("actor_label", 255).notNullable().defaultTo("");
    t.string("action", 64).notNullable().index();
    t.string("entity_type", 64).notNullable().defaultTo("").index();
    t.string("entity_id", 64).notNullable().defaultTo("").index();
    t.string("entity_label", 255).notNullable().defaultTo("");
    ts(knex, t, "timestamp").notNullable().defaultTo(now).index();
    t.string("ip_address", 45);
    t.json("metadata");
  });

  await knex.schema.createTable("notifications", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    t.string("type", 20).notNullable().defaultTo("SYSTEM");
    t.string("message", 500).notNullable();
    t.string("link", 255).notNullable().defaultTo("");
    t.boolean("is_read").notNullable().defaultTo(false);
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    t.index(["user_id", "is_read"]);
  });

  // One row (id = 1) holding institution policy: FR-CIR-06/10, nothing hard-coded.
  await knex.schema.createTable("library_settings", (t) => {
    t.integer("id").primary();
    t.string("library_name", 200).notNullable().defaultTo("University Central Library");
    t.string("institution_name", 200).notNullable().defaultTo("Your University");
    t.boolean("fines_enabled").notNullable().defaultTo(true);
    t.decimal("fine_per_day", 8, 2).notNullable().defaultTo(5);
    t.decimal("max_fine_per_loan", 8, 2).notNullable().defaultTo(500);
    t.string("currency", 10).notNullable().defaultTo("BDT");
    t.integer("grace_days").notNullable().defaultTo(0);
    t.boolean("renewals_enabled").notNullable().defaultTo(true);
    t.boolean("reservations_enabled").notNullable().defaultTo(true);
    t.integer("reservation_hold_days").notNullable().defaultTo(3);
    t.boolean("block_checkout_when_overdue").notNullable().defaultTo(true);
    t.integer("reminder_days_before_due").notNullable().defaultTo(2);
    t.boolean("blog_comments_enabled").notNullable().defaultTo(true);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
  });

  // ---------------------------------------------------------------- catalogue
  await knex.schema.createTable("categories", (t) => {
    t.increments("id");
    t.string("name", 100).notNullable().unique();
    t.text("description");
    t.boolean("is_active").notNullable().defaultTo(true);
    ts(knex, t, "created_at").notNullable().defaultTo(now);
  });

  // A catalogue record (title/edition): FR-BK-02/03.
  await knex.schema.createTable("book_titles", (t) => {
    t.increments("id");
    t.string("book_id", 20).unique();
    t.string("title", 300).notNullable().index();
    t.string("authors", 300).notNullable();
    t.string("edition", 50).notNullable().defaultTo("");
    t.string("publisher", 200).notNullable().defaultTo("");
    t.integer("publication_year");
    t.string("isbn", 20).notNullable().defaultTo("").index();
    t.text("description");
    t.string("keywords", 500).notNullable().defaultTo("");
    t.boolean("is_archived").notNullable().defaultTo(false);
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
  });

  await knex.schema.createTable("book_title_categories", (t) => {
    t.integer("book_title_id").unsigned().notNullable().references("book_titles.id").onDelete("CASCADE");
    t.integer("category_id").unsigned().notNullable().references("categories.id").onDelete("CASCADE");
    t.primary(["book_title_id", "category_id"]);
  });

  // One physical item with its own shelf location: FR-BK-04/05.
  await knex.schema.createTable("book_copies", (t) => {
    t.increments("id");
    t.integer("book_title_id").unsigned().notNullable().references("book_titles.id").onDelete("RESTRICT");
    t.integer("copy_number").notNullable();
    t.string("copy_id", 30).notNullable().unique(); // also the barcode
    t.string("floor", 10).notNullable();
    t.string("almirah_no", 10).notNullable();
    t.string("row_no", 10).notNullable();
    t.string("status", 12).notNullable().defaultTo("AVAILABLE").index();
    t.date("acquisition_date");
    t.string("acquisition_source", 200).notNullable().defaultTo("");
    t.decimal("price", 10, 2);
    t.string("notes", 300).notNullable().defaultTo("");
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
    t.unique(["book_title_id", "copy_number"]);
  });

  // ---------------------------------------------------------------- circulation
  await knex.schema.createTable("loan_policies", (t) => {
    t.increments("id");
    t.string("member_type", 20).notNullable().unique();
    t.integer("max_loans").notNullable().defaultTo(3);
    t.integer("loan_days").notNullable().defaultTo(14);
    t.integer("max_renewals").notNullable().defaultTo(2);
    t.integer("renewal_days").notNullable().defaultTo(14);
    t.integer("max_reservations").notNullable().defaultTo(3);
  });

  await knex.schema.createTable("loans", (t) => {
    t.increments("id");
    t.integer("book_copy_id").unsigned().notNullable().references("book_copies.id").onDelete("RESTRICT");
    t.integer("user_id").unsigned().notNullable().references("users.id").onDelete("RESTRICT");
    ts(knex, t, "checkout_date").notNullable().defaultTo(now).index();
    t.date("due_date").notNullable();
    ts(knex, t, "return_date");
    t.string("status", 10).notNullable().defaultTo("ACTIVE").index();
    t.integer("renew_count").notNullable().defaultTo(0);
    t.integer("processed_by_id").unsigned().notNullable().references("users.id").onDelete("RESTRICT");
    t.integer("returned_to_id").unsigned().references("users.id").onDelete("RESTRICT");
    t.string("return_condition", 12).notNullable().defaultTo("");
    t.decimal("fine_amount", 10, 2).notNullable().defaultTo(0);
    t.boolean("fine_paid").notNullable().defaultTo(false);
    ts(knex, t, "fine_paid_at");
    t.boolean("fine_waived").notNullable().defaultTo(false);
    t.date("last_reminder_on");
    t.string("notes", 300).notNullable().defaultTo("");
    // Equals book_copy_id while the loan is ACTIVE, NULL afterwards. The UNIQUE index
    // makes it impossible for one copy to be on two active loans (FR-CIR-09).
    t.integer("active_copy_key").unique();
  });

  await knex.schema.createTable("reservations", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    t.integer("book_title_id").unsigned().notNullable().references("book_titles.id").onDelete("CASCADE");
    t.integer("book_copy_id").unsigned().references("book_copies.id").onDelete("SET NULL");
    ts(knex, t, "request_date").notNullable().defaultTo(now);
    t.string("status", 10).notNullable().defaultTo("WAITING").index();
    t.date("ready_until");
    ts(knex, t, "closed_at");
  });

  // ---------------------------------------------------------------- digital library
  await knex.schema.createTable("digital_resources", (t) => {
    t.increments("id");
    t.string("title", 300).notNullable();
    t.string("authors", 300).notNullable();
    t.string("resource_type", 12).notNullable().defaultTo("EBOOK");
    t.string("publisher", 200).notNullable().defaultTo("");
    t.integer("publication_year");
    t.text("description");
    t.string("keywords", 500).notNullable().defaultTo("");
    t.string("file_path", 255).notNullable().defaultTo(""); // random name under PRIVATE_MEDIA_ROOT
    t.string("original_filename", 255).notNullable().defaultTo("");
    t.bigInteger("file_size").notNullable().defaultTo(0);
    t.string("file_type", 10).notNullable().defaultTo("");
    t.string("external_url", 500).notNullable().defaultTo("");
    t.string("access_level", 12).notNullable().defaultTo("INSTITUTION");
    t.json("allowed_member_types");
    t.boolean("allow_download").notNullable().defaultTo(true);
    t.boolean("is_active").notNullable().defaultTo(true);
    t.string("disabled_reason", 300).notNullable().defaultTo("");
    t.integer("uploaded_by_id").unsigned().references("users.id").onDelete("SET NULL");
    ts(knex, t, "uploaded_at").notNullable().defaultTo(now);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
    t.integer("view_count").notNullable().defaultTo(0);
  });

  await knex.schema.createTable("digital_resource_categories", (t) => {
    t.integer("digital_resource_id").unsigned().notNullable().references("digital_resources.id").onDelete("CASCADE");
    t.integer("category_id").unsigned().notNullable().references("categories.id").onDelete("CASCADE");
    t.primary(["digital_resource_id", "category_id"]);
  });

  // ---------------------------------------------------------------- publications & blog
  await knex.schema.createTable("publications", (t) => {
    t.increments("id");
    t.string("record_id", 20).unique();
    t.integer("submitter_id").unsigned().notNullable().references("users.id").onDelete("RESTRICT");
    t.string("title", 300).notNullable();
    t.string("authors", 500).notNullable();
    t.text("abstract").notNullable();
    t.string("keywords", 300).notNullable();
    t.string("kind", 10).notNullable().defaultTo("PAPER");
    t.string("department", 120).notNullable().defaultTo("");
    t.string("file_path", 255).notNullable().defaultTo("");
    t.string("original_filename", 255).notNullable().defaultTo("");
    t.string("external_link", 500).notNullable().defaultTo("");
    t.string("doi", 100).notNullable().defaultTo("");
    t.string("visibility", 12).notNullable().defaultTo("PUBLIC");
    t.string("status", 20).notNullable().defaultTo("DRAFT").index();
    t.boolean("rights_confirmed").notNullable().defaultTo(false);
    ts(knex, t, "rights_confirmed_at");
    t.integer("reviewer_id").unsigned().references("users.id").onDelete("SET NULL");
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
    ts(knex, t, "submitted_at");
    ts(knex, t, "decided_at");
    ts(knex, t, "published_at");
  });

  await knex.schema.createTable("review_comments", (t) => {
    t.increments("id");
    t.integer("publication_id").unsigned().notNullable().references("publications.id").onDelete("CASCADE");
    t.integer("author_id").unsigned().notNullable().references("users.id").onDelete("RESTRICT");
    t.text("message").notNullable();
    t.string("decision", 20).notNullable().defaultTo("");
    ts(knex, t, "created_at").notNullable().defaultTo(now);
  });

  await knex.schema.createTable("blog_posts", (t) => {
    t.increments("id");
    t.integer("author_id").unsigned().notNullable().references("users.id").onDelete("RESTRICT");
    t.string("title", 200).notNullable();
    t.string("slug", 220).notNullable().unique();
    t.string("summary", 300).notNullable().defaultTo("");
    t.text("body").notNullable();
    t.string("category", 12).notNullable().defaultTo("EDUCATIONAL");
    t.string("tags", 200).notNullable().defaultTo("");
    t.string("cover_path", 255).notNullable().defaultTo("");
    t.string("status", 10).notNullable().defaultTo("DRAFT").index();
    t.text("moderation_note");
    t.integer("moderated_by_id").unsigned().references("users.id").onDelete("SET NULL");
    t.boolean("comments_enabled").notNullable().defaultTo(true);
    ts(knex, t, "created_at").notNullable().defaultTo(now);
    ts(knex, t, "updated_at").notNullable().defaultTo(now);
    ts(knex, t, "submitted_at");
    ts(knex, t, "published_at");
  });

  await knex.schema.createTable("blog_comments", (t) => {
    t.increments("id");
    t.integer("post_id").unsigned().notNullable().references("blog_posts.id").onDelete("CASCADE");
    t.integer("author_id").unsigned().notNullable().references("users.id").onDelete("CASCADE");
    t.text("body").notNullable();
    t.boolean("is_hidden").notNullable().defaultTo(false);
    ts(knex, t, "created_at").notNullable().defaultTo(now);
  });

  // ---------------------------------------------------------------- AI usage (no chat text stored)
  await knex.schema.createTable("ai_usage_logs", (t) => {
    t.increments("id");
    t.integer("user_id").unsigned().references("users.id").onDelete("SET NULL");
    ts(knex, t, "created_at").notNullable().defaultTo(now).index();
    t.string("provider", 30).notNullable();
    t.boolean("ai_used").notNullable().defaultTo(false);
    t.string("outcome", 30).notNullable();
    t.integer("latency_ms").notNullable().defaultTo(0);
    t.integer("results_found").notNullable().defaultTo(0);
    t.integer("recommendations_shown").notNullable().defaultTo(0);
    t.integer("ungrounded_ids_dropped").notNullable().defaultTo(0);
    t.integer("prompt_chars").notNullable().defaultTo(0);
  });
};

exports.down = async function (knex) {
  for (const t of [
    "ai_usage_logs", "blog_comments", "blog_posts", "review_comments", "publications", "digital_resource_categories",
    "digital_resources", "reservations", "loans", "loan_policies", "book_copies", "book_title_categories", "book_titles",
    "categories", "library_settings", "notifications", "audit_logs", "refresh_tokens", "user_preferences", "qr_tokens", "users",
  ]) {
    await knex.schema.dropTableIfExists(t);
  }
};
