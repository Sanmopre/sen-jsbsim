# The cameras of the image generator Iris as C++: iris.FreeView, iris.AttachView, iris.GimbalView and their sensors.
add_sen_package(
  TARGET iris
  DESCRIPTION "Cameras of Iris"
  BASE_PATH ${CMAKE_CURRENT_LIST_DIR}/stl
  STL_FILES
    stl/iris/common.stl stl/iris/view.stl stl/iris/gimbal.stl stl/iris/sensors/sensor.stl stl/iris/sensors/eo.stl stl/iris/sensors/ir.stl
    stl/iris/feedback.stl stl/iris/iris.stl
  NO_SCHEMA
  PUBLIC_SYMBOLS
)
