add_sen_package(
  TARGET fleet
  DESCRIPTION "Smart aircraft flown by JSBSim"
  STL_FILES stl/fleet/types.stl stl/fleet/fleet.stl stl/fleet/cameras.stl
  SOURCES 
    src/camera_manager.cpp src/command_post.cpp src/contacts.cpp src/convert.cpp src/effects.cpp src/entity.cpp src/fleet_manager.cpp src/smart_aircraft.cpp src/web_folder.cpp
  DEPS rpr_fom iris
  PRIVATE_DEPS sen::util sen::kernel flight
  SCHEMA_PATH ${CMAKE_CURRENT_BINARY_DIR}
)
