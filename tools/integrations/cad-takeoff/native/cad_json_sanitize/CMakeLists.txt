cmake_minimum_required(VERSION 3.20)
project(cad_json_sanitize CXX)
add_executable(cad_json_sanitize cad_json_sanitize.cpp)
set_target_properties(cad_json_sanitize PROPERTIES
    CXX_STANDARD 17
    CXX_STANDARD_REQUIRED ON
    RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR})
