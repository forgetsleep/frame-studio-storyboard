package com.videoworkflow.provider;

import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
final class StudioKeyStore {
  private final Path path;
  private final SecureRandom random = new SecureRandom();

  StudioKeyStore(@Value("${studio.ai.key-file:${user.home}/.config/huijing/model.key}") String file) {
    path = Path.of(file).toAbsolutePath();
  }

  private synchronized SecretKeySpec key(boolean create) throws Exception {
    if (create && Files.notExists(path)) {
      Files.createDirectories(path.getParent());
      byte[] bytes = new byte[32];
      random.nextBytes(bytes);
      Files.createFile(path, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
      Files.write(path,bytes);
    }
    byte[] bytes = Files.readAllBytes(path);
    if (bytes.length!=32) throw new IllegalStateException();
    return new SecretKeySpec(bytes,"AES");
  }

  String protect(String account, String provider, String secret, boolean encrypt) throws Exception {
    var cipher = Cipher.getInstance("AES/GCM/NoPadding");
    byte[] iv = new byte[12];
    byte[] data;
    if (encrypt) {
      random.nextBytes(iv);
      data = secret.getBytes(StandardCharsets.UTF_8);
    } else {
      byte[] raw = Base64.getDecoder().decode(secret);
      System.arraycopy(raw,0,iv,0,12);
      data = Arrays.copyOfRange(raw,12,raw.length);
    }
    cipher.init(encrypt ? Cipher.ENCRYPT_MODE : Cipher.DECRYPT_MODE,key(encrypt),new GCMParameterSpec(128,iv));
    cipher.updateAAD((account+":"+provider).getBytes(StandardCharsets.UTF_8));
    var value = cipher.doFinal(data);
    if (!encrypt) return new String(value,StandardCharsets.UTF_8);
    var packed = Arrays.copyOf(iv,12+value.length);
    System.arraycopy(value,0,packed,12,value.length);
    return Base64.getEncoder().encodeToString(packed);
  }
}
