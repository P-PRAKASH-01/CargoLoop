import { connectDatabase } from "../src/config/db.js";
import { loadEnvironment } from "../src/config/env.js";
import User from "../src/models/User.js";

loadEnvironment();

async function seedAdmin() {
  const name = process.env.ADMIN_NAME;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!name || !email || !password || password.length < 12) {
    throw new Error("Set ADMIN_NAME, ADMIN_EMAIL, and an ADMIN_PASSWORD of at least 12 characters");
  }

  await connectDatabase(process.env.MONGODB_URI);
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    if (existingUser.role !== "admin") {
      throw new Error("The configured admin email already belongs to a non-admin user");
    }
    console.log("Admin account already exists; no changes made.");
    return;
  }

  await User.createWithPassword({ name, email, password, role: "admin" });
  console.log("Admin account created.");
}

seedAdmin()
  .catch((error) => {
    console.error("Failed to seed admin:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    const mongoose = await import("mongoose");
    await mongoose.default.disconnect();
  });
