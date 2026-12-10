#pragma once

namespace cad_trace {
// ABI order matches cadWorldRays in the browser.
enum class WorldRay : unsigned { Diffuse, Camera, Glossy, Transmission, Singular, SingularTransmission, Volume, DiffuseTransmission, Count };
constexpr unsigned world_ray_count = static_cast<unsigned>(WorldRay::Count);
constexpr unsigned world_ray_index(WorldRay ray) { return static_cast<unsigned>(ray); }
constexpr WorldRay continuous_world_rays[]{WorldRay::Diffuse,WorldRay::Glossy,WorldRay::Transmission,WorldRay::Volume,WorldRay::DiffuseTransmission};
}
