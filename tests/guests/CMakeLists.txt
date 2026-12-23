add_sen_package(
  TARGET guests
  DESCRIPTION "Platforms of another program, for the tests"
  STL_FILES stl/guests/guests.stl
  SOURCES guests.cpp iris.cpp
  DEPS rpr_fom iris
  PRIVATE_DEPS sen::util sen::kernel
  NO_SCHEMA
)
