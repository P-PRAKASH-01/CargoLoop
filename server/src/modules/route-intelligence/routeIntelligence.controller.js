import { previewRoute } from "./routeIntelligence.service.js";
import { parseRoutePreviewInput } from "./routeIntelligence.validation.js";

export async function previewRouteHandler(req, res) {
  const input = parseRoutePreviewInput(req.body);
  const result = await previewRoute(input);
  res.json({
    success: true,
    data: result
  });
}
