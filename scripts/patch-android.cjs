// AGP 9 uyumu: yerleşik Kotlin ile çakışan eklenti ayarlarını düzeltir (npm install sonrası tekrar çalışır)
const fs = require('fs');
const edit = (p, fn) => { if (fs.existsSync(p)) fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
edit('node_modules/@capacitor-community/admob/android/build.gradle', s =>
  s.replace("apply plugin: 'kotlin-android'\n", '').replace(/\n    kotlinOptions \{[^}]*\}\n/, '\n'));
edit('node_modules/@capacitor/local-notifications/android/build.gradle', s =>
  s.replace('    jvmToolchain(21)', '    compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21 }'));
