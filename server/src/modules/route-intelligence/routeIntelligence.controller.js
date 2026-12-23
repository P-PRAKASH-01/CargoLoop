import { evaluateRoute, previewRoute } from "./routeIntelligence.service.js";
import { parseRouteEvaluateInput, parseRoutePreviewInput } from "./routeIntelligence.validation.js";

export async function previewRouteHandler(req, res) {
  const input = parseRoutePreviewInput(req.body);
  const result = await previewRoute(input);
  res.json({
    success: true,
    data: result
  });
}

export async function evaluateRouteHandler(req, res) {
  const input = parseRouteEvaluateInput(req.body);
  const evaluation = evaluateRoute(input);
  res.json({
    success: true,
    data: evaluation
  });
}
