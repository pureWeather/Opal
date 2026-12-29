//! LX 自定义源加密 / 摘要 / 随机数 / zlib 辅助。

use std::io::{Read, Write};

use aes::{Aes128, Aes192, Aes256};
use base64::{Engine, engine::general_purpose::STANDARD};
use cipher::{BlockEncrypt, BlockSizeUser, KeyInit, consts::U16};
use md5::{Digest, Md5};
use num_bigint::BigUint;
use serde::Deserialize;
use serde_json::{Value, json};

const MAX_INFLATE_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CryptoPayload {
    op: String,
    #[serde(default)]
    data: Option<String>,
    #[serde(default)]
    data_base64: Option<bool>,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    iv: Option<String>,
    #[serde(default)]
    size: Option<usize>,
}

fn decode_b64(value: Option<&str>) -> Result<Vec<u8>, String> {
    STANDARD
        .decode(value.unwrap_or_default())
        .map_err(|_| "Base64 数据无效".to_string())
}

pub(super) fn execute(payload: CryptoPayload) -> Result<Value, String> {
    match payload.op.as_str() {
        "md5" => {
            let owned;
            let data: &[u8] = if payload.data_base64 == Some(true) {
                owned = decode_b64(payload.data.as_deref())?;
                &owned
            } else {
                payload.data.as_deref().unwrap_or_default().as_bytes()
            };
            Ok(json!({ "hex": hex::encode(Md5::digest(data)) }))
        }
        "aesEncrypt" => {
            let data = decode_b64(payload.data.as_deref())?;
            let key = decode_b64(payload.key.as_deref())?;
            let iv = payload
                .iv
                .as_deref()
                .map(|iv| decode_b64(Some(iv)))
                .transpose()?;
            let mode = payload.mode.as_deref().unwrap_or("aes-128-cbc");
            let out = aes_encrypt(&data, mode, &key, iv.as_deref())?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        }
        "rsaEncrypt" => {
            let data = decode_b64(payload.data.as_deref())?;
            let key = payload.key.as_deref().unwrap_or_default();
            let out = rsa_encrypt(&data, key)?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        }
        "randomBytes" => {
            let size = payload.size.unwrap_or(16).clamp(1, 4096);
            let mut buffer = vec![0u8; size];
            getrandom::fill(&mut buffer).map_err(|error| format!("随机数生成失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(buffer) }))
        }
        "inflate" => {
            let data = decode_b64(payload.data.as_deref())?;
            let mut decoder =
                flate2::read::ZlibDecoder::new(data.as_slice()).take(MAX_INFLATE_BYTES);
            let mut out = Vec::new();
            decoder
                .read_to_end(&mut out)
                .map_err(|error| format!("解压失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        }
        "deflate" => {
            let data = decode_b64(payload.data.as_deref())?;
            let mut encoder =
                flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
            encoder
                .write_all(&data)
                .map_err(|error| format!("压缩失败：{error}"))?;
            let out = encoder
                .finish()
                .map_err(|error| format!("压缩失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        }
        other => Err(format!("不支持的工具操作：{other}")),
    }
}

fn aes_encrypt(data: &[u8], mode: &str, key: &[u8], iv: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let mode = mode.to_ascii_lowercase();
    let mut parts = mode.split('-');
    let (Some("aes"), Some(bits), Some(block_mode), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err(format!("不支持的加密模式：{mode}"));
    };
    let expected_key_len = match bits {
        "128" => 16,
        "192" => 24,
        "256" => 32,
        _ => return Err(format!("不支持的加密模式：{mode}")),
    };
    if key.len() != expected_key_len {
        return Err("AES 密钥长度不匹配".into());
    }
    let iv = match block_mode {
        "cbc" => Some(iv.ok_or_else(|| "AES-CBC 缺少 IV".to_string())?),
        "ecb" => None,
        _ => return Err(format!("不支持的加密模式：{mode}")),
    };
    if let Some(iv) = iv
        && iv.len() != 16
    {
        return Err("AES IV 长度无效".into());
    }
    Ok(match bits {
        "128" => encrypt_blocks::<Aes128>(key, data, iv),
        "192" => encrypt_blocks::<Aes192>(key, data, iv),
        _ => encrypt_blocks::<Aes256>(key, data, iv),
    })
}

/// 就地构造 PKCS#7 填充末块，避免整段明文的中间 `Vec` 拷贝。
fn encrypt_blocks<C>(key: &[u8], data: &[u8], iv: Option<&[u8]>) -> Vec<u8>
where
    C: BlockEncrypt + KeyInit + BlockSizeUser<BlockSize = U16>,
{
    let cipher = C::new_from_slice(key).expect("AES 密钥长度已校验");
    let full_blocks = data.len() / 16;
    let rem = data.len() % 16;
    let pad = (16 - rem) as u8;
    let total_len = (full_blocks + 1) * 16;
    let mut out = Vec::with_capacity(total_len);
    let mut prev = [0u8; 16];
    if let Some(iv) = iv {
        prev.copy_from_slice(iv);
    }

    let encrypt_one = |cipher: &C,
                       chunk: &[u8; 16],
                       prev: &mut [u8; 16],
                       use_cbc: bool,
                       out: &mut Vec<u8>| {
        let mut block = cipher::Block::<C>::default();
        if use_cbc {
            for i in 0..16 {
                block[i] = chunk[i] ^ prev[i];
            }
        } else {
            block.copy_from_slice(chunk);
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        if use_cbc {
            prev.copy_from_slice(&block);
        }
    };

    let use_cbc = iv.is_some();
    for chunk in data[..full_blocks * 16].chunks_exact(16) {
        let chunk_arr: &[u8; 16] = chunk.try_into().expect("块长度固定 16");
        encrypt_one(&cipher, chunk_arr, &mut prev, use_cbc, &mut out);
    }

    let mut last = [pad; 16];
    last[..rem].copy_from_slice(&data[full_blocks * 16..]);
    encrypt_one(&cipher, &last, &mut prev, use_cbc, &mut out);
    out
}

fn read_tlv(input: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, rest) = input.split_first()?;
    let (&length_byte, mut rest) = rest.split_first()?;
    let length = if length_byte & 0x80 == 0 {
        length_byte as usize
    } else {
        let count = (length_byte & 0x7f) as usize;
        if count == 0 || count > 4 || rest.len() < count {
            return None;
        }
        let mut length = 0usize;
        for byte in &rest[..count] {
            length = (length << 8) | *byte as usize;
        }
        rest = &rest[count..];
        length
    };
    if rest.len() < length {
        return None;
    }
    Some((tag, &rest[..length], &rest[length..]))
}

fn strip_leading_zero(bytes: &[u8]) -> &[u8] {
    match bytes.iter().position(|byte| *byte != 0) {
        Some(index) => &bytes[index..],
        None => &[0],
    }
}

fn parse_pkcs1(der: &[u8]) -> Result<(&[u8], &[u8]), String> {
    let (tag, value, _) = read_tlv(der).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if tag != 0x30 {
        return Err("RSA 公钥格式无效".into());
    }
    let (modulus_tag, modulus, rest) =
        read_tlv(value).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    let (exponent_tag, exponent, _) =
        read_tlv(rest).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if modulus_tag != 0x02 || exponent_tag != 0x02 {
        return Err("RSA 公钥格式无效".into());
    }
    Ok((strip_leading_zero(modulus), strip_leading_zero(exponent)))
}

fn parse_rsa_public_key(der: &[u8]) -> Result<(&[u8], &[u8]), String> {
    let (tag, value, _) = read_tlv(der).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if tag != 0x30 {
        return Err("RSA 公钥格式无效".into());
    }
    let (first_tag, _first_value, rest) =
        read_tlv(value).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if first_tag == 0x30 && !rest.is_empty() {
        // SubjectPublicKeyInfo: SEQUENCE { AlgorithmIdentifier, BIT STRING }
        let (bit_tag, bit_value, _) =
            read_tlv(rest).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
        if bit_tag != 0x03 || bit_value.is_empty() || bit_value[0] != 0 {
            return Err("RSA 公钥格式无效".into());
        }
        return parse_pkcs1(&bit_value[1..]);
    }
    parse_pkcs1(der)
}

fn pem_to_der(pem: &str) -> Result<Vec<u8>, String> {
    let text = pem.trim();
    let body: String = if text.contains("-----BEGIN") {
        text.lines()
            .filter(|line| !line.trim_start().starts_with("-----"))
            .map(str::trim)
            .collect()
    } else {
        text.split_whitespace().collect()
    };
    STANDARD
        .decode(body)
        .map_err(|_| "RSA 公钥格式无效".to_string())
}

/// 对齐 LX 的 `rsaEncrypt`：明文左侧补零到 128 字节后做 RSA_NO_PADDING 加密。
fn rsa_encrypt(data: &[u8], pem: &str) -> Result<Vec<u8>, String> {
    if data.len() > 128 {
        return Err("RSA 明文超过 128 字节".into());
    }
    let der = pem_to_der(pem)?;
    let (modulus, exponent) = parse_rsa_public_key(&der)?;
    let modulus = BigUint::from_bytes_be(modulus);
    let exponent = BigUint::from_bytes_be(exponent);
    let mut padded = [0u8; 128];
    padded[128 - data.len()..].copy_from_slice(data);
    let encrypted = BigUint::from_bytes_be(&padded).modpow(&exponent, &modulus);
    let bytes = encrypted.to_bytes_be();
    let key_len = modulus.bits().div_ceil(8) as usize;
    if bytes.len() > key_len {
        return Err("RSA 公钥长度异常".into());
    }
    let mut out = vec![0u8; key_len - bytes.len()];
    out.extend_from_slice(&bytes);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_128_ecb_matches_nist_vector() {
        let key: Vec<u8> = (0u8..16).collect();
        let data: Vec<u8> = (0u8..16).map(|i| i * 0x11).collect();
        let out = aes_encrypt(&data, "aes-128-ecb", &key, None).expect("encrypt");
        assert_eq!(
            &out[..16],
            &hex::decode("69c4e0d86a7b0430d8cdb78070b4c55a").unwrap()[..]
        );
        assert_eq!(out.len(), 32);
    }

    #[test]
    fn aes_cbc_round_trip_matches_manual_vector() {
        // NIST SP 800-38A F.2.1 CBC-AES128.Encrypt 前两块
        let key = hex::decode("2b7e151628aed2a6abf7158809cf4f3c").unwrap();
        let iv = hex::decode("000102030405060708090a0b0c0d0e0f").unwrap();
        let data = hex::decode("6bc1bee22e409f96e93d7e117393172a").unwrap();
        let out = aes_encrypt(&data, "aes-128-cbc", &key, Some(&iv)).expect("encrypt");
        assert_eq!(
            &out[..16],
            &hex::decode("7649abac8119b246cee98e9b12e9197d").unwrap()[..]
        );
    }

    #[test]
    fn aes_cbc_partial_block_pads_in_place() {
        let key = hex::decode("2b7e151628aed2a6abf7158809cf4f3c").unwrap();
        let iv = hex::decode("000102030405060708090a0b0c0d0e0f").unwrap();
        let data = b"hello lx aes";
        let out = aes_encrypt(data, "aes-128-cbc", &key, Some(&iv)).expect("encrypt");
        assert_eq!(out.len(), 16);
        let mut padded = [4u8; 16];
        padded[..data.len()].copy_from_slice(data);
        assert_eq!(out, &aes_encrypt(&padded, "aes-128-cbc", &key, Some(&iv)).unwrap()[..16]);
    }

    fn der_tlv(tag: u8, value: &[u8]) -> Vec<u8> {
        let mut out = vec![tag];
        if value.len() < 0x80 {
            out.push(value.len() as u8);
        } else if value.len() < 0x100 {
            out.extend_from_slice(&[0x81, value.len() as u8]);
        } else {
            out.extend_from_slice(&[0x82, (value.len() >> 8) as u8, value.len() as u8]);
        }
        out.extend_from_slice(value);
        out
    }

    fn test_public_key_pem(spki: bool) -> (String, Vec<u8>, BigUint) {
        let mut modulus = vec![0x80u8];
        modulus.extend((0..127).map(|index| index as u8));
        let mut modulus_int = vec![0x00u8];
        modulus_int.extend_from_slice(&modulus);
        let pkcs1 = der_tlv(
            0x30,
            &[
                der_tlv(0x02, &modulus_int),
                der_tlv(0x02, &[0x01, 0x00, 0x01]),
            ]
            .concat(),
        );
        let der = if spki {
            let algorithm = der_tlv(
                0x30,
                &[
                    &[
                        0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
                    ][..],
                    &[0x05, 0x00],
                ]
                .concat(),
            );
            let mut bits = vec![0x00u8];
            bits.extend_from_slice(&pkcs1);
            der_tlv(0x30, &[algorithm, der_tlv(0x03, &bits)].concat())
        } else {
            pkcs1
        };
        let body = STANDARD.encode(&der);
        let label = if spki { "PUBLIC KEY" } else { "RSA PUBLIC KEY" };
        let pem = format!("-----BEGIN {label}-----\n{body}\n-----END {label}-----");
        (pem, modulus, BigUint::from(65537u32))
    }

    #[test]
    fn rsa_encrypt_matches_raw_rsa_no_padding() {
        for spki in [false, true] {
            let (pem, modulus_bytes, exponent) = test_public_key_pem(spki);
            let data = b"hello";
            let out = rsa_encrypt(data, &pem).expect("rsa encrypt");
            assert_eq!(out.len(), 128);
            let mut padded = [0u8; 128];
            padded[128 - data.len()..].copy_from_slice(data);
            let modulus = BigUint::from_bytes_be(&modulus_bytes);
            let expected = BigUint::from_bytes_be(&padded)
                .modpow(&exponent, &modulus)
                .to_bytes_be();
            let mut expected_bytes = vec![0u8; 128 - expected.len()];
            expected_bytes.extend_from_slice(&expected);
            assert_eq!(out, expected_bytes);
        }
    }
}
