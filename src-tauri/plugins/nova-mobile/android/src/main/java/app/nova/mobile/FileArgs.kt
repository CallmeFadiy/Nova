package app.nova.mobile

import app.tauri.annotation.InvokeArg

@InvokeArg
class FilePathArgs {
    var path: String = ""
}

@InvokeArg
class FilePathsArgs {
    var paths: Array<String> = emptyArray()
}
