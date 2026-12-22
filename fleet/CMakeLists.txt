add_sen_package(
  TARGET fleet
  DESCRIPTION "Smart aircraft flown by JSBSim"
  STL_FILES stl/fleet/types.stl stl/fleet/fleet.stl
  SOURCES src/probe.cpp
  DEPS rpr_fom
  PRIVATE_DEPS sen::util sen::kernel flight
  SCHEMA_PATH ${CMAKE_CURRENT_BINARY_DIR}
)
