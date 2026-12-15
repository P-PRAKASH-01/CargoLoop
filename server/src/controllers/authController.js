import User from "../models/User.js";
import {
  clearSessionCookie,
  createAccessToken,
  setSessionCookie
} from "../middleware/auth.js";
import { httpError } from "../utils/httpError.js";
import { parseLoginInput, parseRegistrationInput } from "../validation/auth.js";

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role
  };
}

export async function register(req, res) {
  const { name, email, password } = parseRegistrationInput(req.body);
  const user = await User.createWithPassword({ name, email, password });
  const token = createAccessToken(user.id, user.sessionVersion);
  setSessionCookie(res, token);

  res.status(201).json({
    success: true,
    data: {
      user: publicUser(user)
    }
  });
}

export async function login(req, res) {
  const { email, password } = parseLoginInput(req.body);
  const user = await User.findOne({ email }).select("+passwordHash +sessionVersion");

  if (!user || !(await user.verifyPassword(password))) {
    throw httpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
  }
  const token = createAccessToken(user.id, user.sessionVersion);
  setSessionCookie(res, token);

  res.json({
    success: true,
    data: {
      user: publicUser(user)
    }
  });
}

export async function currentUser(req, res) {
  res.json({ success: true, data: { user: publicUser(req.user) } });
}

export async function logout(req, res) {
  await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } });
  clearSessionCookie(res);
  res.json({ success: true, data: { loggedOut: true } });
}
