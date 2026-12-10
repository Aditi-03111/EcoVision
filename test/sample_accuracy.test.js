import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { validateEvent } from '../backend/schemas/event.js';
import { detectObjects } from '../backend/services/detection.js';
import { lookupSampleAnnotation } from '../backend/services/sampleAnnotations.js';

const manifest = JSON.parse(await readFile(new URL('../backend/ml/samples/annotations.json', import.meta.url), 'utf8'));

test('every bundled photo and clip has annotations that match its bytes', async () => {
  const expectedPaths = manifest.flatMap(({ assets }) => assets.map(({ file }) => file)).sort();
  const bundledPaths = (await Promise.all(['sample_images', 'sample_videos'].map(async (dir) =>
    (await readdir(dir)).filter((file) => /\.(jpg|mp4|webm)$/i.test(file)).map((file) => `${dir}/${file}`)))).flat().sort();
  assert.deepEqual(expectedPaths, bundledPaths);

  for (const { assets, ...annotation } of manifest) {
    for (const { file } of assets) assert.deepEqual(await lookupSampleAnnotation(resolve(file)), annotation, file);
  }
});

test('annotations follow the content rather than misleading sample or upload names', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'ecovision-samples-'));
  try {
    const tiger = join(temp, 'dog.jpg');
    await copyFile('sample_images/tiger_portrait.jpg', tiger);
    const result = await detectObjects({ path: tiger, originalName: 'dog.jpg' });
    assert.equal(result.inferenceMode, 'sample_annotation');
    assert.equal(result.evaluationEligible, false);
    assert.deepEqual(result.detections.map(({ species, confidence }) => [species, confidence]), [['Tiger', null]]);
    assert.ok(validateEvent({
      imagePath: '/uploads/dog.jpg',
      originalName: 'dog.jpg',
      location: 'Demo',
      timestamp: new Date().toISOString(),
      detections: result.detections,
      inferenceMetadata: { inferenceMode: result.inferenceMode }
    }));
    assert.deepEqual((await lookupSampleAnnotation('sample_images/lion_and_cub.jpg')).objects.map(({ species }) => species), ['Lion', 'Lion']);
    assert.deepEqual((await lookupSampleAnnotation('sample_images/greater_one_horned_rhino.jpg')).objects.map(({ species }) => species), ['Rhino']);
    assert.deepEqual((await lookupSampleAnnotation('sample_videos/orange_clouds.jpg')).objects, []);

    const video = join(temp, 'clip.webm');
    await copyFile('sample_videos/siberian_tiger_clip.webm', video);
    const clip = await detectObjects({ path: video, originalName: 'clip.webm' });
    assert.equal(clip.mediaType, 'video');
    assert.equal(clip.detections[0].species, 'Tiger');
    assert.ok(clip.detections[0].videoTimestamp > 0);
    assert.equal(dirname(clip.keyframePath), temp);
    assert.ok((await readFile(clip.keyframePath)).length > 0);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
