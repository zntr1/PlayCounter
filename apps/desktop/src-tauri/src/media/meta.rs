//! Native Windows Shell metadata and thumbnail extraction for linked images
//! and video clips, without bundling ffmpeg.

use super::files::{clean_path_text, is_wic_image};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaProperties {
    pub duration_seconds: Option<f64>,
    pub encoded_ms: Option<i64>,
}

/// Reads duration (videos) and date-encoded / date-taken properties for a
/// batch of files on one COM thread.
pub fn read_properties_batch(paths: &[PathBuf]) -> Vec<MediaProperties> {
    if paths.is_empty() {
        return Vec::new();
    }
    imp::read_properties_batch(paths)
}

/// Generates a JPEG thumbnail for a linked image or video clip.
/// Uses WIC directly for standard image formats and falls back to Windows
/// Shell's `IShellItemImageFactory` (which thumbnails MP4, MKV, WebM, MOV,
/// AVI, GIF, AVIF, etc. natively).
pub fn save_media_preview(
    source: &Path,
    destination: &Path,
    width: u32,
    quality: f32,
) -> Result<(), String> {
    if is_wic_image(source)
        && crate::screenshot::save_preview_from_file(source, destination, width, quality).is_ok()
    {
        return Ok(());
    }
    imp::save_shell_thumbnail(source, destination, width, quality)
}

#[cfg(not(windows))]
mod imp {
    use super::MediaProperties;
    use std::path::{Path, PathBuf};

    pub fn read_properties_batch(paths: &[PathBuf]) -> Vec<MediaProperties> {
        vec![MediaProperties::default(); paths.len()]
    }

    pub fn save_shell_thumbnail(
        _source: &Path,
        _destination: &Path,
        _width: u32,
        _quality: f32,
    ) -> Result<(), String> {
        Err("media thumbnails unsupported on this platform".into())
    }
}

#[cfg(windows)]
mod imp {
    use super::{clean_path_text, MediaProperties};
    use crate::screenshot::{save_jpeg, Picture};
    use std::{
        mem::size_of,
        path::{Path, PathBuf},
    };
    use windows::{
        core::HSTRING,
        Win32::{
            Foundation::{FILETIME, SIZE},
            Graphics::Gdi::{
                DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
                BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HGDIOBJ,
            },
            Storage::EnhancedStorage::{
                PKEY_Media_DateEncoded, PKEY_Media_Duration, PKEY_Photo_DateTaken,
            },
            System::{
                Com::{
                    CoInitializeEx, CoUninitialize,
                    StructuredStorage::{
                        PropVariantClear, PropVariantToFileTime, PropVariantToUInt64,
                    },
                    COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED,
                },
                Variant::PSTF_UTC,
            },
            UI::Shell::{
                IShellItemImageFactory,
                PropertiesSystem::{
                    IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_DEFAULT,
                },
                SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_THUMBNAILONLY,
            },
        },
    };

    /// Windows FILETIME epoch (1601-01-01) to Unix epoch (1970-01-01) in 100ns ticks.
    const FILETIME_UNIX_OFFSET_TICKS: u64 = 116_444_736_000_000_000;

    fn filetime_to_unix_ms(ft: FILETIME) -> Option<i64> {
        let ticks = ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);
        let since_unix = ticks.checked_sub(FILETIME_UNIX_OFFSET_TICKS)?;
        let ms = (since_unix / 10_000) as i64;
        // Sanity check: between 1980 and 2100.
        (ms > 315_532_800_000 && ms < 4_102_444_800_000).then_some(ms)
    }

    fn read_one(path: &Path) -> MediaProperties {
        let shell_path = clean_path_text(path);
        let Ok(store) = (unsafe {
            SHGetPropertyStoreFromParsingName::<_, _, IPropertyStore>(
                &HSTRING::from(shell_path),
                None,
                GPS_DEFAULT,
            )
        }) else {
            return MediaProperties::default();
        };

        let duration_seconds = unsafe { store.GetValue(&PKEY_Media_Duration) }
            .ok()
            .and_then(|mut value| {
                let ticks = unsafe { PropVariantToUInt64(&value) }.ok();
                let _ = unsafe { PropVariantClear(&mut value) };
                ticks.filter(|&t| t > 0).map(|t| t as f64 / 10_000_000.0)
            });

        let mut encoded_ms = None;
        for key in [&PKEY_Media_DateEncoded, &PKEY_Photo_DateTaken] {
            if encoded_ms.is_some() {
                break;
            }
            if let Ok(mut value) = unsafe { store.GetValue(key) } {
                let parsed = unsafe { PropVariantToFileTime(&value, PSTF_UTC) }
                    .ok()
                    .and_then(filetime_to_unix_ms);
                let _ = unsafe { PropVariantClear(&mut value) };
                if parsed.is_some() {
                    encoded_ms = parsed;
                }
            }
        }

        MediaProperties {
            duration_seconds,
            encoded_ms,
        }
    }

    pub fn read_properties_batch(paths: &[PathBuf]) -> Vec<MediaProperties> {
        std::thread::scope(|scope| {
            scope
                .spawn(|| {
                    let initialized = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
                    let result = paths.iter().map(|path| read_one(path)).collect();
                    if initialized {
                        unsafe { CoUninitialize() };
                    }
                    result
                })
                .join()
                .unwrap_or_else(|_| vec![MediaProperties::default(); paths.len()])
        })
    }

    struct OwnedBitmap(HBITMAP);
    impl Drop for OwnedBitmap {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(self.0 .0));
                }
            }
        }
    }

    pub fn save_shell_thumbnail(
        source: &Path,
        destination: &Path,
        width: u32,
        quality: f32,
    ) -> Result<(), String> {
        let shell_path = clean_path_text(source);
        let height = ((width as f64) * 9.0 / 16.0).round().max(1.0) as i32;
        let picture = std::thread::scope(|scope| {
            scope
                .spawn(|| -> Result<Picture, String> {
                    let initialized =
                        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
                    let result = extract_shell_bitmap(&shell_path, width as i32, height);
                    if initialized {
                        unsafe { CoUninitialize() };
                    }
                    result
                })
                .join()
                .map_err(|_| "media thumbnail thread stopped".to_string())?
        })?;
        save_jpeg(&picture, destination, quality)?;
        Ok(())
    }

    fn extract_shell_bitmap(shell_path: &str, cx: i32, cy: i32) -> Result<Picture, String> {
        let factory: IShellItemImageFactory =
            unsafe { SHCreateItemFromParsingName(&HSTRING::from(shell_path), None) }
                .map_err(|error| error.message())?;
        let raw_bitmap = unsafe {
            factory.GetImage(SIZE { cx, cy }, SIIGBF_BIGGERSIZEOK | SIIGBF_THUMBNAILONLY)
        }
        .map_err(|error| error.message())?;
        let bitmap = OwnedBitmap(raw_bitmap);

        let mut info = BITMAP::default();
        let read = unsafe {
            GetObjectW(
                HGDIOBJ(bitmap.0 .0),
                size_of::<BITMAP>() as i32,
                Some(&mut info as *mut BITMAP as *mut _),
            )
        };
        if read == 0 || info.bmWidth <= 0 || info.bmHeight <= 0 {
            return Err("invalid shell bitmap".into());
        }
        let width = info.bmWidth as u32;
        let height = info.bmHeight as u32;
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: info.bmWidth,
                // Negative height requests top-down BGRA rows matching Picture.
                biHeight: -info.bmHeight,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bgra = vec![0u8; (width * height * 4) as usize];
        let hdc = unsafe { GetDC(None) };
        let lines = unsafe {
            GetDIBits(
                hdc,
                bitmap.0,
                0,
                height,
                Some(bgra.as_mut_ptr() as *mut _),
                &mut bmi,
                DIB_RGB_COLORS,
            )
        };
        unsafe {
            ReleaseDC(None, hdc);
        }
        if lines == 0 {
            return Err("failed reading shell bitmap pixels".into());
        }
        Ok(Picture {
            width,
            height,
            bgra,
        })
    }
}
