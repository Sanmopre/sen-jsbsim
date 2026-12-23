# The RPR FOM 2.0 classes as C++: rpr.Aircraft and what it is made of.
add_sen_package(
  TARGET rpr_fom
  DESCRIPTION "RPR FOM 2.0"
  BASE_PATH ${CMAKE_CURRENT_LIST_DIR}
  HLA_FOM_DIRS rpr base
  HLA_MAPPINGS_FILE mapping.xml
  NO_SCHEMA
  PUBLIC_SYMBOLS
)
