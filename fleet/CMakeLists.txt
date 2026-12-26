add_sen_package(
  TARGET fleet
  DESCRIPTION "Smart aircraft flown by JSBSim"
  STL_FILES stl/fleet/types.stl stl/fleet/fleet.stl stl/fleet/cameras.stl
  SOURCES 
    src/camera_manager.cpp src/command_post.cpp src/contacts.cpp src/convert.cpp src/effects.cpp src/entity.cpp src/fleet_manager.cpp src/height_file.cpp src/height_manager.cpp src/iris_ground.cpp
    src/playback.cpp src/recordings.cpp src/smart_aircraft.cpp src/web_folder.cpp
    sen_replayer/replayed_object.cpp sen_replayer/replayed_object_proxy.cpp
  DEPS rpr_fom iris
  PRIVATE_DEPS sen::util sen::kernel sen::db flight
  SCHEMA_PATH ${CMAKE_CURRENT_BINARY_DIR}
)
