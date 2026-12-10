#!/usr/bin/env bash
set -euo pipefail

kernel_dir=$(cd -- "$(dirname -- "$0")" && pwd)
repo_dir=$(cd -- "$kernel_dir/../../../.." && pwd)
output="$repo_dir/apps/foundry-web/src/features/cad-platform/materials/cadMaterialKernel.wasm"

"${CAD_MATERIAL_CXX:-clang++}" --target=wasm32 -std=c++17 -O3 -Wall -Wextra \
  -nostdlib -ffreestanding -fno-exceptions -fno-rtti -fuse-ld=lld \
  -Wl,--no-entry,--strip-all,--export-memory,--max-memory=301989888 \
  -Wl,--export=cad_material_abi,--export=cad_material_compile,--export=cad_material_compile_layers \
  -Wl,--export=cad_material_texture_buffer,--export=cad_material_bind,--export=cad_material_preview \
  -Wl,--export=cad_material_graph_program,--export=cad_material_graph_outputs,--export=cad_material_graph_activate \
  -Wl,--export=cad_material_graph_closures,--export=cad_material_graph_activate_composition \
  -Wl,--export=cad_material_graph_volume,--export=cad_material_graph_activate_volume \
  -Wl,--export=cad_material_displacement_prepare,--export=cad_material_displacement_buffer,--export=cad_material_displace \
  "$kernel_dir/cad_material_kernel.cpp" "$kernel_dir/cad_shader_graph.cpp" "$kernel_dir/cad_shader_voronoi.cpp" \
  "$kernel_dir/cad_wasm_memory.cpp" -o "$output"

trace_output="$repo_dir/apps/foundry-web/src/features/cad-platform/lighting/cadPathTracer.wasm"
"${CAD_MATERIAL_CXX:-clang++}" --target=wasm32 -std=c++17 -O3 -Wall -Wextra \
  -nostdlib -ffreestanding -fno-exceptions -fno-rtti -fuse-ld=lld \
  -Wl,--no-entry,--strip-all,--export-memory,--max-memory=536870912 \
  -Wl,--export=cad_trace_abi,--export=cad_trace_allocate,--export=cad_trace_buffer \
  -Wl,--export=cad_trace_build,--export=cad_trace_render_rows,--export=cad_trace_denoise \
  -Wl,--export=cad_trace_samples_traced,--export=cad_trace_active_pixels,--export=cad_trace_denoise_group \
  "$kernel_dir/cad_path_tracer.cpp" "$kernel_dir/cad_trace_geometry.cpp" "$kernel_dir/cad_trace_material.cpp" \
  "$kernel_dir/cad_trace_lighting.cpp" "$kernel_dir/cad_trace_denoise.cpp" "$kernel_dir/cad_trace_volume.cpp" "$kernel_dir/cad_shader_graph.cpp" \
  "$kernel_dir/cad_shader_voronoi.cpp" "$kernel_dir/cad_wasm_memory.cpp" -o "$trace_output"

atmosphere_output="$repo_dir/apps/foundry-web/src/features/cad-platform/lighting/cadAtmosphere.wasm"
"${CAD_MATERIAL_CXX:-clang++}" --target=wasm32 -std=c++17 -O3 -Wall -Wextra \
  -nostdlib -ffreestanding -fno-exceptions -fno-rtti -fuse-ld=lld \
  -Wl,--no-entry,--strip-all,--export-memory \
  -Wl,--export=cad_atmosphere_abi,--export=cad_atmosphere_panorama,--export=cad_atmosphere_solar_irradiance \
  "$kernel_dir/cad_atmosphere.cpp" "$kernel_dir/cad_wasm_memory.cpp" -o "$atmosphere_output"

world_output="$repo_dir/apps/foundry-web/src/features/cad-platform/lighting/cadWorldComposer.wasm"
"${CAD_MATERIAL_CXX:-clang++}" --target=wasm32 -std=c++17 -O3 -Wall -Wextra \
  -nostdlib -ffreestanding -fno-exceptions -fno-rtti -fuse-ld=lld \
  -Wl,--no-entry,--strip-all,--export-memory,--max-memory=134217728 \
  -Wl,--export=cad_world_abi,--export=cad_world_begin,--export=cad_world_constant,--export=cad_world_source \
  -Wl,--export=cad_world_rotation,--export=cad_world_gains,--export=cad_world_accumulate,--export=cad_world_panorama \
  "$kernel_dir/cad_world_composer.cpp" "$kernel_dir/cad_wasm_memory.cpp" -o "$world_output"
