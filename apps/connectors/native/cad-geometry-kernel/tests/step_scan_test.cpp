#include "cad_geometry/protocol.hpp"
#include "cad_geometry/step_scan.hpp"

#include <array>
#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace cad = foundry::cad_geometry;
namespace protocol = foundry::cad_geometry::protocol;

namespace {
void require(bool condition, const char* message) {
  if (!condition) {
    std::cerr << "FAILED: " << message << '\n';
    std::exit(1);
  }
}
}

int main() {
  const std::string source =
      "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');\n"
      "FILE_NAME('sample.ifc','2026-08-24T00:00:00',('Foundry'),('Foundry'),'','','');\n"
      "FILE_SCHEMA(('IFC4X3_ADD2'));\nENDSEC;\nDATA;\n"
      "#1=IFCPERSON($,$,'O''Brien',$,$,$,$,$);\n"
      "/* a comment ; #999 */ #2=IFCWALL('wall',#1,$,(#1,#1));\n"
      "ENDSEC;\nEND-ISO-10303-21;\n";
  std::stringstream input(source);
  std::stringstream index(std::ios::in | std::ios::out | std::ios::binary);
  cad::StepEntityIndexWriter writer(index);
  std::vector<cad::StepEntityRecord> records;
  auto result = cad::scan_step_spf(input, [&](const auto& record) {
    records.push_back(record);
    writer.write(record);
  });
  for (const auto& error : result.errors) {
    std::cerr << "STEP fixture error: " << error << '\n';
  }
  require(result.structure_ok && result.scan_complete, "valid STEP fixture accepted");
  require(result.entity_count == 2 && result.reference_count == 3, "entities and references counted");
  require(result.schema_names.size() == 1 && result.schema_names[0] == "IFC4X3_ADD2",
          "IFC schema extracted");
  require(records[0].entity_type == "IFCPERSON" && records[1].entity_type == "IFCWALL",
          "entity types indexed");
  require(records[1].max_nesting_depth == 2 && records[1].reference_count == 3,
          "nested arguments and references indexed");
  require(records[1].reference_ids == std::vector<std::uint64_t>{1, 1, 1},
          "reference targets indexed");
  const auto summary = writer.finish(result.input_bytes, result.structure_ok);
  require(summary.record_count == 2 && summary.directory_bytes == 16, "index finalized");
  require(summary.index_bytes == index.str().size(), "index byte size exact");

  index.seekg(0);
  std::array<char, 8> magic{};
  index.read(magic.data(), static_cast<std::streamsize>(magic.size()));
  require(magic == std::array<char, 8>{'C','A','D','S','T','I','0','1'}, "index magic");
  require(protocol::read_little_endian<std::uint32_t>(index) == 1, "index version");
  require(protocol::read_little_endian<std::uint32_t>(index) == 64, "index header bytes");
  require(protocol::read_little_endian<std::uint64_t>(index) == 2, "index record count");

  std::stringstream duplicate(
      "ISO-10303-21;HEADER;FILE_SCHEMA(('IFC4'));ENDSEC;DATA;"
      "#1=IFCWALL($);#1=IFCDOOR($);ENDSEC;END-ISO-10303-21;");
  const auto invalid = cad::scan_step_spf(duplicate);
  require(!invalid.structure_ok && invalid.invalid_statement_count > 0,
          "duplicate instance identifier rejected");

  std::stringstream unterminated(
      "ISO-10303-21;HEADER;FILE_SCHEMA(('IFC4'));ENDSEC;DATA;#1=IFCWALL('broken);"
      "ENDSEC;END-ISO-10303-21;");
  require(!cad::scan_step_spf(unterminated).structure_ok, "unterminated string rejected");

  std::stringstream dangling(
      "ISO-10303-21;HEADER;FILE_SCHEMA(('IFC4'));ENDSEC;DATA;"
      "#1=IFCWALL(#99);ENDSEC;END-ISO-10303-21;");
  const auto dangling_result = cad::scan_step_spf(dangling);
  require(!dangling_result.structure_ok && dangling_result.unresolved_reference_count == 1,
          "unresolved reference rejected");

  std::cout << "cad native STEP-SPF scan and index tests passed\n";
  return 0;
}
