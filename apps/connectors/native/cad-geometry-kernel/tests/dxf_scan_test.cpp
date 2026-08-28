#include "cad_geometry/dxf_scan.hpp"

#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>

namespace cad = foundry::cad_geometry;

namespace {

void require(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAILED: " << message << '\n';
    std::exit(1);
  }
}

cad::DxfScanResult scan(const std::string& source) {
  std::istringstream input(source);
  return cad::scan_ascii_dxf(input);
}

}  // namespace

int main() {
  std::string valid_source =
      "0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC1032\r\n"
      "9\r\n$INSUNITS\r\n70\r\n4\r\n9\r\n$MEASUREMENT\r\n70\r\n1\r\n"
      "9\r\n$EXTMIN\r\n10\r\n-12.5\r\n20\r\n3.25\r\n30\r\n0.0\r\n"
      "9\r\n$EXTMAX\r\n10\r\n125.12345678901234\r\n20\r\n88.0\r\n30\r\n2.0\r\n"
      "0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n"
      "0\r\nLINE\r\n5\r\n10A\r\n8\r\n";
  valid_source.append("\xE5\xA2\x99\xE4\xBD\x93", 6);
  valid_source +=
      "\r\n0\r\nCIRCLE\r\n5\r\n10B\r\n8\r\nWALL\r\n"
      "0\r\nENDSEC\r\n0\r\nEOF\r\n";
  const auto valid = scan(valid_source);
  require(valid.structure_ok, "valid DXF structure");
  require(valid.tag_count == 27, "valid DXF tag count");
  require(valid.entity_record_count == 2, "valid DXF entity count");
  require(valid.entities_section_record_count == 2, "ENTITIES records counted");
  require(valid.section_count == 2 && valid.end_section_count == 2, "valid section nesting");
  require(valid.eof_count == 1, "valid EOF count");
  require(valid.utf8_valid && valid.has_non_ascii, "UTF-8 detection");
  require(valid.acad_version == "AC1032", "header version parsed");
  require(valid.ins_units == 4 && valid.measurement == 1, "header unit metadata parsed");
  require(valid.ext_min.has_value() && (*valid.ext_min)[0] == -12.5 &&
              (*valid.ext_min)[1] == 3.25 && (*valid.ext_min)[2] == 0.0,
          "header minimum extent parsed");
  require(valid.ext_max.has_value() && (*valid.ext_max)[0] == 125.12345678901234 &&
              (*valid.ext_max)[1] == 88.0 && (*valid.ext_max)[2] == 2.0,
          "header maximum extent parsed");
  require(valid.header_values_valid && valid.invalid_header_value_count == 0,
          "header values validated");
  require(valid.header_section_count == 1 && valid.entities_section_count == 1,
          "required DXF sections counted");
  require(valid.handle_count == 2 && valid.layer_reference_count == 2,
          "entity handles and layers counted");
  require(valid.entity_type_counts.at("LINE") == 1 &&
              valid.entity_type_counts.at("CIRCLE") == 1,
          "entity type distribution parsed");
  require(valid.layer_counts.at("WALL") == 1, "layer distribution parsed");
  std::ostringstream valid_json;
  cad::write_dxf_scan_json(valid_json, valid);
  require(valid_json.str().find("native-ascii-dxf-structural-scan.v3") != std::string::npos,
          "v3 scan method emitted");
  require(valid_json.str().find("125.12345678901234") != std::string::npos,
          "header coordinates retain round-trip precision");

  const auto proxy = scan(
      "0\nSECTION\n2\nENTITIES\n0\nACAD_PROXY_ENTITY\n"
      "100\nAcDbEntity\n8\n0\n100\nAcDbProxyEntity\n90\n498\n91\n500\n"
      "160\n4\n310\n61626364\n162\n3\n311\n78797A\n"
      "330\nABC\n94\n0\n95\n1032\n70\n1\n0\nENDSEC\n0\nEOF\n");
  require(proxy.structure_ok && proxy.proxy_entity_count == 1,
          "proxy entity evidence accepted");
  require(proxy.proxy_graphics_declared_bytes == 4 &&
              proxy.proxy_graphics_chunk_bytes == 4 &&
              proxy.proxy_entity_data_declared_bytes == 3 &&
              proxy.proxy_entity_data_chunk_bytes == 3,
          "proxy binary byte declarations validated");
  require(proxy.proxy_object_id_count == 1 &&
              proxy.proxy_class_id_counts.at("500") == 1,
          "proxy class and object references counted");

  const auto invalid_proxy = scan(
      "0\nSECTION\n2\nENTITIES\n0\nACAD_PROXY_ENTITY\n"
      "100\nAcDbProxyEntity\n90\n498\n91\n500\n160\n5\n310\n61626364\n"
      "0\nENDSEC\n0\nEOF\n");
  require(!invalid_proxy.structure_ok && invalid_proxy.invalid_proxy_evidence_count == 1,
          "proxy byte length mismatch rejected");

  const auto invalid_group = scan("X\nSECTION\n0\nEOF\n");
  require(!invalid_group.structure_ok, "invalid group code rejected");
  require(invalid_group.invalid_group_code_line == 1, "invalid group code counted");

  const auto odd_lines = scan("0\nSECTION\n2\nENTITIES\n0\n");
  require(!odd_lines.structure_ok && !odd_lines.even_line_count, "odd line count rejected");

  const auto after_eof = scan("0\nSECTION\n0\nENDSEC\n0\nEOF\n999\ntrailing\n");
  require(!after_eof.structure_ok && after_eof.tags_after_eof == 1, "tags after EOF rejected");

  const auto unnamed_section = scan("0\nSECTION\n0\nENDSEC\n0\nEOF\n");
  require(!unnamed_section.structure_ok && unnamed_section.invalid_section_name_count == 1,
          "missing section name rejected");

  std::string invalid_utf8 = "0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n";
  invalid_utf8.push_back(static_cast<char>(0xC0));
  invalid_utf8 += "\n0\nENDSEC\n0\nEOF\n";
  const auto encoded = scan(invalid_utf8);
  require(encoded.structure_ok, "non-UTF-8 values retain structural validity");
  require(!encoded.utf8_valid && encoded.has_non_ascii, "invalid UTF-8 reported");

  const auto missing_entities = scan(
      "0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n");
  require(!missing_entities.structure_ok && missing_entities.entities_section_count == 0,
          "missing ENTITIES section rejected");

  const auto duplicate_entities = scan(
      "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n"
      "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n");
  require(!duplicate_entities.structure_ok && duplicate_entities.entities_section_count == 2,
          "duplicate ENTITIES sections rejected");

  const auto invalid_units = scan(
      "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n999\n0\nENDSEC\n"
      "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n");
  require(!invalid_units.structure_ok && !invalid_units.header_values_valid &&
              invalid_units.invalid_header_value_count == 1,
          "invalid engineering unit metadata rejected");

  std::string binary = "AutoCAD Binary DXF\r\n";
  binary.push_back(static_cast<char>(0x1A));
  binary.push_back('\0');
  binary += "payload";
  const auto binary_result = scan(binary);
  require(binary_result.binary_dxf && binary_result.format == "binary_dxf",
          "binary DXF signature detected");
  require(!binary_result.structure_ok, "binary DXF is not claimed as ASCII-valid");

  std::cout << "cad native DXF scan tests passed\n";
  return 0;
}
