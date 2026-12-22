// Optional profile photo for each user. Works on PostgreSQL and MySQL 8.
// `photo` is the stored file path (private storage), `photo_updated_at` lets
// browsers cache the image until it changes.

function ts(knex, t, name) {
  return knex.client.config.client === "pg" ? t.timestamp(name, { useTz: true }) : t.datetime(name, { precision: 3 });
}

exports.up = async function (knex) {
  await knex.schema.alterTable("users", (t) => {
    t.string("photo", 200);
    ts(knex, t, "photo_updated_at");
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable("users", (t) => {
    t.dropColumn("photo_updated_at");
    t.dropColumn("photo");
  });
};
