// Database connection for the app and for `npx knex migrate:latest`.
// DATABASE_URL decides the database: postgres://... (PostgreSQL) or mysql://... (MySQL).
const config = require("./src/config");

function connectionFor(url) {
  const client = url.startsWith("mysql") ? "mysql2" : "pg";
  const connection = client === "mysql2"
    ? { uri: url, timezone: "Z", dateStrings: ["DATE"], charset: "utf8mb4" }
    : { connectionString: url };
  return {
    client,
    connection,
    pool: { min: 0, max: config.DB_POOL_MAX },
    migrations: { directory: __dirname + "/db/migrations" },
  };
}

module.exports = connectionFor(config.DATABASE_URL);
module.exports.connectionFor = connectionFor;
