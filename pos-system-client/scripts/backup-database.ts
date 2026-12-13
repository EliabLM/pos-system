import { spawn } from 'child_process';
import { pipeline } from 'stream/promises';
import { createGzip } from 'zlib';
import * as fs from 'fs';
import * as path from 'path';
import { createPrismaClient } from '@pos/core/prisma-client';

const config = {
  suffix: process.argv.find(arg => arg.startsWith('--suffix='))?.split('=')[1],
  outputDir: process.argv.find(arg => arg.startsWith('--output-dir='))?.split('=')[1] || './backups',
  schemaOnly: process.argv.includes('--schema-only'),
  dataOnly: process.argv.includes('--data-only'),
  compress: process.argv.includes('--compress'),
  databaseUrl: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
};

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

function log(message: string, color = colors.reset) {
  console.log(`${color}${message}${colors.reset}`);
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

async function dumpDatabase(args: string[], password: string, filepath: string): Promise<void> {
  const partialPath = `${filepath}.partial`;
  const pgDump = spawn('pg_dump', args, {
    env: { ...process.env, PGPASSWORD: password },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = new Promise<void>((resolve, reject) => {
    pgDump.on('error', reject);
    pgDump.on('close', code => code === 0 ? resolve() : reject(new Error(`pg_dump terminó con código ${code}`)));
  });
  const output = fs.createWriteStream(partialPath);
  const written = config.compress
    ? pipeline(pgDump.stdout, createGzip(), output)
    : pipeline(pgDump.stdout, output);

  const failures = (await Promise.allSettled([exited, written]))
    .flatMap(result => result.status === 'rejected' && result.reason instanceof Error ? [result.reason.message] : []);

  if (failures.length > 0) {
    fs.rmSync(partialPath, { force: true });
    throw new Error(failures.join('; '));
  }

  fs.renameSync(partialPath, filepath);
}

async function backupDatabase() {
  log('\n' + '='.repeat(60), colors.bright);
  log('  BACKUP DE BASE DE DATOS', colors.bright);
  log('='.repeat(60) + '\n', colors.bright);

  try {
    if (!config.databaseUrl) {
      throw new Error('Falta DIRECT_URL o DATABASE_URL: pásala como variable de entorno o con --env-file=<archivo>');
    }

    const dbUrl = new URL(config.databaseUrl);
    const dbConfig = {
      host: dbUrl.hostname,
      port: dbUrl.port || '5432',
      database: dbUrl.pathname.slice(1).split('?')[0],
      username: decodeURIComponent(dbUrl.username),
      password: decodeURIComponent(dbUrl.password),
    };

    log('📊 Configuración de base de datos:', colors.blue);
    log(`   Host:     ${dbConfig.host}`, colors.reset);
    log(`   Port:     ${dbConfig.port}`, colors.reset);
    log(`   Database: ${dbConfig.database}`, colors.reset);
    log(`   Username: ${dbConfig.username}\n`, colors.reset);

    if (!fs.existsSync(config.outputDir)) {
      fs.mkdirSync(config.outputDir, { recursive: true });
      log(`📁 Directorio de backups creado: ${config.outputDir}`, colors.green);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const suffix = config.suffix || timestamp;
    const extension = config.compress ? '.sql.gz' : '.sql';
    const filename = `pos-system-backup-${suffix}${extension}`;
    const filepath = path.join(config.outputDir, filename);

    log(`📝 Archivo de backup: ${filename}\n`, colors.cyan);

    const pgDumpArgs = [
      '-h', dbConfig.host,
      '-p', dbConfig.port,
      '-U', dbConfig.username,
      '-d', dbConfig.database,
      '--no-owner',
      '--no-acl',
    ];

    if (config.schemaOnly) {
      pgDumpArgs.push('--schema-only');
      log('⚙️  Modo: Solo schema (sin datos)', colors.yellow);
    } else if (config.dataOnly) {
      pgDumpArgs.push('--data-only');
      log('⚙️  Modo: Solo datos (sin schema)', colors.yellow);
    } else {
      log('⚙️  Modo: Schema + Datos (completo)', colors.green);
    }

    if (config.compress) {
      log('⚙️  Compresión: Habilitada (gzip)\n', colors.green);
    }

    const prisma = createPrismaClient(config.databaseUrl);
    const stats = {
      users: await prisma.user.count(),
      organizations: await prisma.organization.count(),
      sales: await prisma.sale.count(),
      products: await prisma.product.count(),
    };
    await prisma.$disconnect();

    log('📊 Estadísticas de base de datos:', colors.blue);
    log(`   Usuarios:       ${stats.users}`, colors.reset);
    log(`   Organizaciones: ${stats.organizations}`, colors.reset);
    log(`   Ventas:         ${stats.sales}`, colors.reset);
    log(`   Productos:      ${stats.products}\n`, colors.reset);

    log('🔄 Ejecutando backup...', colors.blue);
    const startTime = Date.now();

    await dumpDatabase(pgDumpArgs, dbConfig.password, filepath);

    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    log(`✅ Backup completado en ${duration}s\n`, colors.green);

    const fileStats = fs.statSync(filepath);
    const fileSize = formatBytes(fileStats.size);

    log('📦 Información del backup:', colors.blue);
    log(`   Archivo:  ${filename}`, colors.reset);
    log(`   Ruta:     ${filepath}`, colors.reset);
    log(`   Tamaño:   ${fileSize}`, colors.reset);
    log(`   Fecha:    ${fileStats.mtime.toLocaleString()}\n`, colors.reset);

    const metadataFilename = filename.replace(extension, '.json');
    const metadataPath = path.join(config.outputDir, metadataFilename);

    const metadata = {
      filename,
      filepath,
      timestamp: new Date().toISOString(),
      database: dbConfig.database,
      host: dbConfig.host,
      size: fileStats.size,
      sizeFormatted: fileSize,
      schemaOnly: config.schemaOnly,
      dataOnly: config.dataOnly,
      compressed: config.compress,
      statistics: stats,
      durationSeconds: parseFloat(duration),
    };

    fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
    log(`📋 Metadatos guardados: ${metadataFilename}\n`, colors.green);

    const backupFiles = fs.readdirSync(config.outputDir)
      .filter(f => f.endsWith('.sql') || f.endsWith('.sql.gz'))
      .sort()
      .reverse();

    if (backupFiles.length > 1) {
      log('📚 Backups existentes:', colors.blue);
      backupFiles.slice(0, 5).forEach(file => {
        const stat = fs.statSync(path.join(config.outputDir, file));
        const size = formatBytes(stat.size);
        const isCurrent = file === filename ? ' ← ACTUAL' : '';
        log(`   ${file} (${size})${isCurrent}`, colors.reset);
      });

      if (backupFiles.length > 5) {
        log(`   ... y ${backupFiles.length - 5} más`, colors.reset);
      }
      log('', colors.reset);
    }

    log('💡 Recomendaciones:', colors.cyan);
    const verifyCommand = config.compress
      ? `gunzip -c "${filepath}" | grep "PostgreSQL database dump complete"`
      : `grep "PostgreSQL database dump complete" "${filepath}"`;
    log(`   1. Verificar el backup: ${verifyCommand}`, colors.reset);
    log(`   2. Guardar en lugar seguro (cloud storage)`, colors.reset);
    log(`   3. Probar restauración en staging`, colors.reset);
    log(`   4. Mantener múltiples backups (rotación)\n`, colors.reset);

    log('🔄 Para restaurar este backup:', colors.yellow);
    if (config.compress) {
      log(`   gunzip -c ${filepath} | psql -h ${dbConfig.host} -U ${dbConfig.username} -d ${dbConfig.database}\n`, colors.cyan);
    } else {
      log(`   psql -h ${dbConfig.host} -U ${dbConfig.username} -d ${dbConfig.database} < ${filepath}\n`, colors.cyan);
    }

    log('✅ Backup completado exitosamente\n', colors.green);

    return {
      success: true,
      filepath,
      size: fileSize,
      metadata,
    };
  } catch (error) {
    log(`\n❌ Error creando backup: ${error}`, colors.red);
    if (error instanceof Error && error.message.includes('pg_dump')) {
      log('\n💡 Asegúrate de tener PostgreSQL client tools instalado:', colors.yellow);
      log('   - Ubuntu/Debian: sudo apt-get install postgresql-client', colors.reset);
      log('   - macOS: brew install postgresql', colors.reset);
      log('   - Windows: Descargar desde postgresql.org\n', colors.reset);
    }
    throw error;
  }
}

async function cleanupOldBackups(keepLast = 10) {
  log('\n🧹 Limpiando backups antiguos...', colors.blue);

  try {
    const backupFiles = fs.readdirSync(config.outputDir)
      .filter(f => f.startsWith('pos-system-backup-') && (f.endsWith('.sql') || f.endsWith('.sql.gz')))
      .map(f => ({
        name: f,
        path: path.join(config.outputDir, f),
        mtime: fs.statSync(path.join(config.outputDir, f)).mtime,
      }))
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

    if (backupFiles.length <= keepLast) {
      log(`   ℹ️  Solo hay ${backupFiles.length} backups, no se elimina ninguno\n`, colors.yellow);
      return;
    }

    const toDelete = backupFiles.slice(keepLast);
    log(`   🗑️  Eliminando ${toDelete.length} backups antiguos:`, colors.yellow);

    for (const file of toDelete) {
      fs.unlinkSync(file.path);
      log(`      - ${file.name}`, colors.reset);

      const metadataPath = file.path.replace(/\.sql(\.gz)?$/, '.json');
      if (fs.existsSync(metadataPath)) {
        fs.unlinkSync(metadataPath);
      }
    }

    log(`\n   ✅ ${toDelete.length} backups eliminados, ${keepLast} conservados\n`, colors.green);
  } catch (error) {
    log(`   ⚠️  Error en limpieza: ${error}\n`, colors.red);
  }
}

async function main() {
  try {
    await backupDatabase();

    if (process.argv.includes('--cleanup')) {
      await cleanupOldBackups(10);
    }

    process.exit(0);
  } catch (error) {
    log(`\n💥 Error fatal: ${error}`, colors.red);
    process.exit(1);
  }
}

main();
