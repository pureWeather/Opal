//! Windows 平台原生对话框辅助（COM 文件夹选择器）。

struct ComGuard;

impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe { windows::Win32::System::Com::CoUninitialize() };
    }
}

struct CoTaskMemGuard(*mut u16);

impl Drop for CoTaskMemGuard {
    fn drop(&mut self) {
        unsafe {
            windows::Win32::System::Com::CoTaskMemFree(Some(self.0 as *const core::ffi::c_void));
        }
    }
}

pub(crate) fn pick_folder(current: &str, owner_hwnd: Option<isize>) -> Result<Option<String>, String> {
    use windows::{
        Win32::{
            Foundation::{ERROR_CANCELLED, HWND},
            System::Com::{
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
                IBindCtx,
            },
            UI::Shell::{
                FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog,
                IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
            },
        },
        core::{HRESULT, HSTRING},
    };

    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED)
            .ok()
            .map_err(|error| format!("初始化目录选择器失败：{}", error.message()))?;
        let _com = ComGuard;
        let dialog: IFileOpenDialog = CoCreateInstance(
            &FileOpenDialog,
            None::<&windows::core::IUnknown>,
            CLSCTX_INPROC_SERVER,
        )
        .map_err(|error| format!("创建目录选择器失败：{}", error.message()))?;
        dialog
            .SetOptions(FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST)
            .map_err(|error| format!("设置目录选择器失败：{}", error.message()))?;
        dialog
            .SetTitle(&HSTRING::from("选择缓存目录"))
            .map_err(|error| format!("设置目录选择器失败：{}", error.message()))?;
        if !current.trim().is_empty() {
            let path = HSTRING::from(current);
            if let Ok(folder) =
                SHCreateItemFromParsingName::<_, _, IShellItem>(&path, None::<&IBindCtx>)
            {
                let _ = dialog.SetFolder(&folder);
            }
        }
        let owner = owner_hwnd.map(|handle| HWND(handle as *mut core::ffi::c_void));
        match dialog.Show(owner) {
            Ok(()) => (),
            Err(error) if error.code() == HRESULT::from_win32(ERROR_CANCELLED.0) => return Ok(None),
            Err(error) => return Err(format!("选择目录失败：{}", error.message())),
        }
        let item = dialog
            .GetResult()
            .map_err(|error| format!("读取所选目录失败：{}", error.message()))?;
        let name = item
            .GetDisplayName(SIGDN_FILESYSPATH)
            .map_err(|error| format!("读取所选目录失败：{}", error.message()))?;
        let _name_guard = CoTaskMemGuard(name.0);
        name.to_string()
            .map(Some)
            .map_err(|error| format!("读取所选目录失败：{error}"))
    }
}
