add_sen_package(
  TARGET guests
  DESCRIPTION "Platforms of another program, for the tests"
  STL_FILES stl/guests/guests.stl
  SOURCES guests.cpp
  DEPS rpr_fom
  PRIVATE_DEPS sen::util sen::kernel
  NO_SCHEMA
)
