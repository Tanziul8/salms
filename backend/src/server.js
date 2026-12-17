// Start the API server:  npm start
const config = require("./config");
const { createApp } = require("./app");

createApp().listen(config.PORT, () => {
  console.log(`SALMS API listening on http://localhost:${config.PORT}/api/`);
});
