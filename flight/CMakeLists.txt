# The flight library: JSBSim aircraft, autopilot and pilot logic. It knows nothing about sen.
add_library(flight STATIC
  src/airframe.cpp
  src/autopilot.cpp
  src/effects.cpp
  src/math.cpp
  src/fleet.cpp
  src/model.cpp
  src/pilot.cpp
  src/pilot_figures.cpp
  src/pilot_patterns.cpp
  src/pilot_tactics.cpp
  src/pilot_team.cpp
  src/pilot_display.cpp
  src/systems.cpp
  src/terrain.cpp
)
target_include_directories(flight PUBLIC include)
target_link_libraries(flight PRIVATE libJSBSim)
target_compile_features(flight PUBLIC cxx_std_17)
set_target_properties(flight PROPERTIES POSITION_INDEPENDENT_CODE ON)
