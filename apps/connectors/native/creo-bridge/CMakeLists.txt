cmake_minimum_required(VERSION 3.20)

project(creo_native_bridge VERSION 0.1.0 LANGUAGES CXX)

option(CREO_BRIDGE_WITH_TOOLKIT "Build with PTC Creo Pro/TOOLKIT runtime provider" OFF)
set(CREO_TOOLKIT_ROOT "" CACHE PATH "Path to Creo Common Files/protoolkit")

add_executable(creo-native-bridge
  src/main.cpp
  src/process_probe.cpp
  src/protocol.cpp
  src/runtime.cpp
  src/scaffold_provider.cpp
)

target_include_directories(creo-native-bridge PRIVATE include)
target_compile_features(creo-native-bridge PRIVATE cxx_std_17)

if(CREO_BRIDGE_WITH_TOOLKIT)
  if(NOT CREO_TOOLKIT_ROOT)
    message(FATAL_ERROR "CREO_TOOLKIT_ROOT is required when CREO_BRIDGE_WITH_TOOLKIT=ON")
  endif()

  target_sources(creo-native-bridge PRIVATE
    src/toolkit_export.cpp
    src/toolkit_provider.cpp
  )
  target_compile_definitions(creo-native-bridge PRIVATE
    CREO_BRIDGE_WITH_TOOLKIT=1
    PRO_MACHINE=36
    PRO_OS=4
    _WSTDIO_DEFINED
    PRO_USE_VAR_ARGS
    PRO_USE_VAR_ARG
    PT_ASYNC_MD
  )
  target_include_directories(creo-native-bridge PRIVATE "${CREO_TOOLKIT_ROOT}/includes")

  if(WIN32)
    target_link_directories(creo-native-bridge PRIVATE "${CREO_TOOLKIT_ROOT}/x86e_win64/obj")
    target_link_libraries(creo-native-bridge PRIVATE
      protkmd_NU
      ptasyncmd
      ucore
      udata
      wsock32
      advapi32
      mpr
      winspool
      netapi32
      psapi
      gdi32
      shell32
      comdlg32
      ole32
      ws2_32
    )
  endif()
endif()

if(MSVC)
  target_compile_definitions(creo-native-bridge PRIVATE _CRT_SECURE_NO_WARNINGS)
  target_compile_options(creo-native-bridge PRIVATE /W4 /permissive-)
else()
  target_compile_options(creo-native-bridge PRIVATE -Wall -Wextra -pedantic)
endif()
