export const cadAreaBeamSide = 5;
export const cadAreaBeamSamples = cadAreaBeamSide ** 2;

// The quadrature follows the part of the emitter that can reach the shaded point,
// so even a narrow beam can illuminate a point close to a large emitter.
export const cadAreaBeamGlsl = `
  const float cadAreaBeamPi = 3.14159265359;
  struct CadAreaBeam {
    vec3 normal, major, minor;
    vec2 axes, origin;
    float depth, radius, xMin, xMax;
    bool ellipse;
  };

  bool cadAreaBeamContains(vec2 uv, vec2 axes, bool ellipse) {
    vec2 offset = uv / axes;
    return ellipse ? dot(offset, offset) <= 1.0 : max(abs(offset.x), abs(offset.y)) <= 1.0;
  }

  CadAreaBeam cadAreaBeamRegion(vec3 delta, vec3 halfWidth, vec3 halfHeight, bool ellipse, vec2 profile) {
    CadAreaBeam beam;
    beam.axes = vec2(length(halfWidth), length(halfHeight));
    beam.major = halfWidth / beam.axes.x;
    beam.minor = halfHeight / beam.axes.y;
    beam.normal = normalize(cross(beam.minor, beam.major));
    beam.origin = vec2(dot(-delta, beam.major), dot(-delta, beam.minor));
    beam.depth = dot(-delta, beam.normal);
    beam.radius = max(0.0, beam.depth * profile.x);
    beam.xMin = max(-beam.axes.x, beam.origin.x - beam.radius);
    beam.xMax = min(beam.axes.x, beam.origin.x + beam.radius);
    beam.ellipse = ellipse;
    return beam;
  }

  const float cadAreaBeamNodes[5] = float[5](0.046910077, 0.230765345, 0.5, 0.769234655, 0.953089923);
  const float cadAreaBeamWeights[5] = float[5](0.118463443, 0.239314335, 0.284444444, 0.239314335, 0.118463443);

  float cadAreaBeamSample(CadAreaBeam beam, vec2 profile, int sampleIndex, out vec3 incoming, out float distance) {
    incoming = -beam.normal;
    distance = beam.depth;
    if (beam.depth <= 1e-6) return 0.0;
    if (profile.x < 0.0) return cadAreaBeamContains(beam.origin, beam.axes, beam.ellipse) ? cadAreaBeamPi : 0.0;
    float width = beam.xMax - beam.xMin;
    if (width <= 0.0 || beam.radius <= 0.0) return 0.0;
    int column = sampleIndex % ${cadAreaBeamSide}, row = sampleIndex / ${cadAreaBeamSide};
    float x = mix(beam.xMin, beam.xMax, cadAreaBeamNodes[column]);
    float dx = x - beam.origin.x;
    float xRatio = dx / beam.radius;
    float coneHeight = beam.radius * sqrt(max(0.0, 1.0 - xRatio * xRatio));
    float yRadius = beam.axes.y;
    if (beam.ellipse) {
      float ellipseRatio = x / beam.axes.x;
      yRadius *= sqrt(max(0.0, 1.0 - ellipseRatio * ellipseRatio));
    }
    float bottom = max(-yRadius, beam.origin.y - coneHeight);
    float top = min(yRadius, beam.origin.y + coneHeight);
    if (top <= bottom) return 0.0;
    vec2 lateral = vec2(dx, mix(bottom, top, cadAreaBeamNodes[row]) - beam.origin.y);
    float measure = width * (top - bottom) * cadAreaBeamWeights[column] * cadAreaBeamWeights[row];
    float gain = profile.y * max(0.0, 1.0 - length(lateral) / beam.radius);
    vec3 delta = incoming * beam.depth + beam.major * lateral.x + beam.minor * lateral.y;
    distance = length(delta);
    incoming = delta / distance;
    return gain * measure * (beam.depth / distance) / (distance * distance);
  }
`;
