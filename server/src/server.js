import "dotenv/config";
import app from "./app.js";
import { connectDatabase } from "./config/db.js";

const port = Number(process.env.PORT) || 5000;

async function start() {
  await connectDatabase(process.env.MONGODB_URI);
  app.listen(port, () => {
    console.log(`CargoLoop API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error("Failed to start CargoLoop API:", error.message);
  process.exit(1);
});
