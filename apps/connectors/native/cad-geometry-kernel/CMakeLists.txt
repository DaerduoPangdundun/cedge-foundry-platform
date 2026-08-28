cmake_minimum_required(VERSION 3.20)

project(foundry_cad_geometry_kernel VERSION 1.2.0 LANGUAGES CXX)

include(GNUInstallDirs)
include(CMakePackageConfigHelpers)

function(cad_configure_target target_name)
  target_include_directories(${target_name} PUBLIC
    $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
    $<INSTALL_INTERFACE:${CMAKE_INSTALL_INCLUDEDIR}>
  )
  target_compile_features(${target_name} PUBLIC cxx_std_20)
  if(MSVC)
    target_compile_options(${target_name} PRIVATE /W4 /WX /permissive-)
  else()
    target_compile_options(${target_name} PRIVATE -Wall -Wextra -Wpedantic -Werror)
  endif()
endfunction()

add_library(cad-geometry-stream STATIC
  src/stream_normalize.cpp
)
cad_configure_target(cad-geometry-stream)
set_target_properties(cad-geometry-stream PROPERTIES EXPORT_NAME cad_geometry_stream)
add_library(Foundry::cad_geometry_stream ALIAS cad-geometry-stream)

add_library(cad-geometry-dxf STATIC
  src/dxf_entity_index.cpp
  src/dxf_scan.cpp
)
cad_configure_target(cad-geometry-dxf)
set_target_properties(cad-geometry-dxf PROPERTIES EXPORT_NAME cad_geometry_dxf)
add_library(Foundry::cad_geometry_dxf ALIAS cad-geometry-dxf)

add_library(cad-geometry-step STATIC
  src/step_scan.cpp
)
cad_configure_target(cad-geometry-step)
set_target_properties(cad-geometry-step PROPERTIES EXPORT_NAME cad_geometry_step)
add_library(Foundry::cad_geometry_step ALIAS cad-geometry-step)

add_library(cad-geometry-gltf STATIC
  src/gltf_scan.cpp
)
cad_configure_target(cad-geometry-gltf)
set_target_properties(cad-geometry-gltf PROPERTIES EXPORT_NAME cad_geometry_gltf)
add_library(Foundry::cad_geometry_gltf ALIAS cad-geometry-gltf)

add_library(cad-geometry-mesh STATIC
  src/obj_scan.cpp
  src/ply_scan.cpp
  src/stl_scan.cpp
)
cad_configure_target(cad-geometry-mesh)
set_target_properties(cad-geometry-mesh PROPERTIES EXPORT_NAME cad_geometry_mesh)
add_library(Foundry::cad_geometry_mesh ALIAS cad-geometry-mesh)

add_library(cad-geometry-topology STATIC
  src/block_footprint.cpp
  src/curve_geometry.cpp
  src/curve_topology.cpp
  src/segment_topology.cpp
)
cad_configure_target(cad-geometry-topology)
set_target_properties(cad-geometry-topology PROPERTIES EXPORT_NAME cad_geometry_topology)
add_library(Foundry::cad_geometry_topology ALIAS cad-geometry-topology)

add_library(cad-geometry-protocols STATIC
  src/block_footprint_protocol.cpp
  src/curve_topology_protocol.cpp
)
cad_configure_target(cad-geometry-protocols)
target_link_libraries(cad-geometry-protocols PUBLIC cad-geometry-topology)
set_target_properties(cad-geometry-protocols PROPERTIES EXPORT_NAME cad_geometry_protocols)
add_library(Foundry::cad_geometry_protocols ALIAS cad-geometry-protocols)

add_executable(foundry-cad-geometry-kernel
  src/main.cpp
)
cad_configure_target(foundry-cad-geometry-kernel)
target_link_libraries(foundry-cad-geometry-kernel PRIVATE
  cad-geometry-dxf
  cad-geometry-gltf
  cad-geometry-mesh
  cad-geometry-step
  cad-geometry-protocols
  cad-geometry-stream
  cad-geometry-topology
)

include(CTest)
if(BUILD_TESTING)
  add_executable(cad-geometry-kernel-tests tests/segment_topology_test.cpp)
  cad_configure_target(cad-geometry-kernel-tests)
  target_link_libraries(cad-geometry-kernel-tests PRIVATE
    cad-geometry-stream
    cad-geometry-topology
  )
  add_test(NAME cad-geometry-kernel-tests COMMAND cad-geometry-kernel-tests)

  add_executable(cad-dxf-scan-tests tests/dxf_scan_test.cpp)
  cad_configure_target(cad-dxf-scan-tests)
  target_link_libraries(cad-dxf-scan-tests PRIVATE cad-geometry-dxf)
  add_test(NAME cad-dxf-scan-tests COMMAND cad-dxf-scan-tests)

  add_executable(cad-dxf-entity-index-tests tests/dxf_entity_index_test.cpp)
  cad_configure_target(cad-dxf-entity-index-tests)
  target_link_libraries(cad-dxf-entity-index-tests PRIVATE cad-geometry-dxf)
  add_test(NAME cad-dxf-entity-index-tests COMMAND cad-dxf-entity-index-tests)

  add_executable(cad-step-scan-tests tests/step_scan_test.cpp)
  cad_configure_target(cad-step-scan-tests)
  target_link_libraries(cad-step-scan-tests PRIVATE cad-geometry-step)
  add_test(NAME cad-step-scan-tests COMMAND cad-step-scan-tests)

  add_executable(cad-stl-scan-tests tests/stl_scan_test.cpp)
  cad_configure_target(cad-stl-scan-tests)
  target_link_libraries(cad-stl-scan-tests PRIVATE cad-geometry-mesh)
  add_test(NAME cad-stl-scan-tests COMMAND cad-stl-scan-tests)

  add_executable(cad-obj-scan-tests tests/obj_scan_test.cpp)
  cad_configure_target(cad-obj-scan-tests)
  target_link_libraries(cad-obj-scan-tests PRIVATE cad-geometry-mesh)
  add_test(NAME cad-obj-scan-tests COMMAND cad-obj-scan-tests)

  add_executable(cad-ply-scan-tests tests/ply_scan_test.cpp)
  cad_configure_target(cad-ply-scan-tests)
  target_link_libraries(cad-ply-scan-tests PRIVATE cad-geometry-mesh)
  add_test(NAME cad-ply-scan-tests COMMAND cad-ply-scan-tests)

  add_executable(cad-gltf-scan-tests tests/gltf_scan_test.cpp)
  cad_configure_target(cad-gltf-scan-tests)
  target_link_libraries(cad-gltf-scan-tests PRIVATE cad-geometry-gltf)
  add_test(NAME cad-gltf-scan-tests COMMAND cad-gltf-scan-tests)

  add_executable(cad-block-footprint-tests tests/block_footprint_test.cpp)
  cad_configure_target(cad-block-footprint-tests)
  target_link_libraries(cad-block-footprint-tests PRIVATE cad-geometry-topology)
  add_test(NAME cad-block-footprint-tests COMMAND cad-block-footprint-tests)

  add_executable(cad-curve-topology-tests tests/curve_topology_test.cpp)
  cad_configure_target(cad-curve-topology-tests)
  target_link_libraries(cad-curve-topology-tests PRIVATE cad-geometry-topology)
  add_test(NAME cad-curve-topology-tests COMMAND cad-curve-topology-tests)
endif()

configure_package_config_file(
  cmake/FoundryCadGeometryConfig.cmake.in
  ${CMAKE_CURRENT_BINARY_DIR}/FoundryCadGeometryConfig.cmake
  INSTALL_DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/FoundryCadGeometry
)
write_basic_package_version_file(
  ${CMAKE_CURRENT_BINARY_DIR}/FoundryCadGeometryConfigVersion.cmake
  VERSION ${PROJECT_VERSION}
  COMPATIBILITY SameMajorVersion
)

install(TARGETS
  cad-geometry-dxf
  cad-geometry-gltf
  cad-geometry-mesh
  cad-geometry-protocols
  cad-geometry-stream
  cad-geometry-step
  cad-geometry-topology
  foundry-cad-geometry-kernel
  EXPORT FoundryCadGeometryTargets
  ARCHIVE DESTINATION ${CMAKE_INSTALL_LIBDIR}
  LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR}
  RUNTIME DESTINATION ${CMAKE_INSTALL_BINDIR}
  INCLUDES DESTINATION ${CMAKE_INSTALL_INCLUDEDIR}
)
install(DIRECTORY include/ DESTINATION ${CMAKE_INSTALL_INCLUDEDIR})
install(
  EXPORT FoundryCadGeometryTargets
  FILE FoundryCadGeometryTargets.cmake
  NAMESPACE Foundry::
  DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/FoundryCadGeometry
)
install(
  FILES
    ${CMAKE_CURRENT_BINARY_DIR}/FoundryCadGeometryConfig.cmake
    ${CMAKE_CURRENT_BINARY_DIR}/FoundryCadGeometryConfigVersion.cmake
  DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/FoundryCadGeometry
)
