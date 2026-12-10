# CAD material kernel

The C++ surface compiler and sphere renderer share the ABI in `cad_material_kernel.h`. The WebGL viewport consumes the compiled linear color, scalar parameters and connected inputs. The preview worker uses the same kernel to sample textures and render the sphere.

Run `bash apps/connectors/native/cad-material-kernel/build-wasm.sh` from the repository root with Clang and LLD available. `CAD_MATERIAL_CXX` can select a different Clang executable. Include the generated `cadMaterialKernel.wasm` when changing the kernel. The web build bundles that file without requiring a C++ toolchain.

Use CMake and CTest in this directory to run the native ABI and rendering checks.
