import User from "../models/User.js";

export async function listAgents(req, res) {
  const agents = await User.find({ role: "agent" })
    .select("name email")
    .sort({ name: 1, _id: 1 })
    .limit(250)
    .lean();

  res.json({
    success: true,
    data: {
      agents: agents.map(({ _id, name, email }) => ({ id: _id, name, email }))
    }
  });
}
