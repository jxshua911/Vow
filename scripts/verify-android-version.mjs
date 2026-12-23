import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function resolveAndroidVersionMetadata(packageVersion, gradleBuildFile) {
  const versionNameMatch = gradleBuildFile.match(
    /def\\s+vowVersionName\\s*=\\s*System\\.getenv\\(["']VOW_VERSION_NAME["']\\)\\s*\\?:\\s*["']([^"']+)["']/,
  );
  const versionCodeMatch = gradleBuildFile.match(
    /def\\s+vowVersionCode\\s*=\\s*System\\.getenv\\(["']VOW_VERSION_CODE["']\\)\\s*\\?:\\s*["'](\\d+)["']/,
  );

  if (!versionNameMatch || !versionCodeMatch) {
    throw new Error('Android Gradle build file must declare VOW_VERSION_NAME and VOW_VERSION_CODE defaults.');
  }

  const versionName = versionNameMatch[1];
  const versionCode = Number.parseInt(versionCodeMatch[1], 10);

  if (typeof packageVersion !== 'string' || !packageVersion.trim()) {
    throw new Error('package.json must declare a non-empty app version.');
  }
  if (versionName !== packageVersion) {
    throw new Error(
      `Version mismatch: package.json is ${packageVersion}, but Android Gradle defaults to ${versionName}.`,
    );
  }
  if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
    throw new Error('Android versionCode must be a positive integer.');
  }

  return { versionName, versionCode: String(versionCode) };
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file://${process.argv[1]}`));

if (isDirectExecution) {
  try {
    const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const gradleBuildFile = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
    const metadata = resolveAndroidVersionMetadata(packageJson.version, gradleBuildFile);

    if (process.argv.includes('--github-env')) {
      if (!process.env.GITHUB_ENV) {
        throw new Error('GITHUB_ENV is required when using --github-env.');
      }
      appendFileSync(
        process.env.GITHUB_ENV,
        `VOW_VERSION_NAME=${metadata.versionName}\\nVOW_VERSION_CODE=${metadata.versionCode}\\n`,
      );
      if (process.env.GITHUB_OUTPUT) {
        appendFileSync(
          process.env.GITHUB_OUTPUT,
          `version_name=${metadata.versionName}\\nversion_code=${metadata.versionCode}\\n`,
        );
      }
    } else {
      process.stdout.write(
        `Android version metadata verified: ${metadata.versionName} (${metadata.versionCode}).\\n`,
      );
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'Android version validation failed.'}\\n`);
    process.exitCode = 1;
  }
}
