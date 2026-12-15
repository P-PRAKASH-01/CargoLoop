import bcrypt from "bcryptjs";
import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254
    },
    passwordHash: {
      type: String,
      required: true,
      select: false
    },
    role: {
      type: String,
      enum: ["admin", "agent"],
      default: "agent",
      required: true
    },
    sessionVersion: {
      type: Number,
      default: 0,
      select: false
    }
  },
  { timestamps: true }
);

userSchema.methods.verifyPassword = function verifyPassword(password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.statics.createWithPassword = async function createWithPassword({
  name,
  email,
  password,
  role = "agent"
}) {
  const passwordHash = await bcrypt.hash(password, 12);
  return this.create({ name, email, passwordHash, role });
};

userSchema.set("toJSON", {
  transform(_document, result) {
    delete result.passwordHash;
    delete result.sessionVersion;
    delete result.__v;
    return result;
  }
});

const User = mongoose.model("User", userSchema);

export default User;
