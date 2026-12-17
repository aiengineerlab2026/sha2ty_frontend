import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Matrix4, Mesh, Vector3 } from "three";
import { meshBox, meshByKey, meshCm, meshKey, meshPlace, sizeAsFurniture, sizeText } from "../meshDimensions";

const cm = (mesh: Mesh, frame: Matrix4, rest?: Parameters<typeof meshPlace>[2]) =>
  meshBox(mesh, meshPlace(mesh, frame, rest).still).getSize(new Vector3()).toArray().map(meshCm);
const ID = new Matrix4();

/** Two boards of one name in a model at 1/100 (authored in cm) the customer stretched 1.5 times wider. */
function model() {
  const root = new Group();
  const inner = new Group();
  root.scale.set(1.5, 1, 1);
  inner.scale.setScalar(0.01);
  const board = new Mesh(new BoxGeometry(40, 200, 1.8));
  const other = new Mesh(new BoxGeometry(10, 10, 10));
  board.name = other.name = "board";
  inner.add(board, other);
  root.add(inner);
  return { root, board, other };
}

test("a mesh is measured at its real size, every scale above it counted", () => {
  const { board, other } = model();
  assert.deepEqual(cm(board, ID), ["60", "200", "1.8"]);
  assert.deepEqual(cm(other, ID), ["15", "10", "10"]);
});

test("turning the piece in the room changes none of its sizes", () => {
  const { root, board } = model();
  const placed = new Group();
  placed.position.set(3, 0, -2);
  placed.rotation.y = Math.PI / 5;
  placed.add(root);
  placed.updateMatrixWorld(true);
  assert.deepEqual(cm(board, placed.matrixWorld), ["60", "200", "1.8"]);
});

test("an open door measures the same as shut", () => {
  const { root, board } = model();
  root.scale.set(1, 1, 1);
  const rest = { position: board.position.clone(), quaternion: board.quaternion.clone(), scale: board.scale.clone() };
  board.rotation.y = 1;
  board.position.x = 12;
  assert.deepEqual(cm(board, ID, rest), ["40", "200", "1.8"]);
  // and the lines swing with it: still, then moved, is where it is now
  const { still, moved } = meshPlace(board, ID, rest);
  moved.multiply(still).elements.forEach((v, i) => assert.ok(Math.abs(v - board.matrixWorld.elements[i]) < 1e-9));
});

test("height stays on Y so depth is never the up axis", () => {
  const s = sizeAsFurniture({ x: 2.17, y: 1.34, z: 0.87 });
  assert.equal(s.width, 2.17);
  assert.equal(s.height, 1.34);
  assert.equal(s.depth, 0.87);
});

test("the selected mesh is found again in a rebuilt copy, also among meshes of one name", () => {
  const { root, other } = model();
  const key = meshKey(root, other)!;
  const copy = root.clone(true);
  assert.equal(meshByKey(copy, key), copy.children[0].children[1]);
  assert.equal(meshByKey(copy, "gone#0"), null);
  assert.equal(meshKey(copy, other), null);
});

test("a size reads in centimetres or inches", () => {
  assert.equal(sizeText(2.24, "cm"), "224");
  assert.equal(sizeText(0.018, "cm", true), "1.8");
  assert.equal(sizeText(2.24, "in"), "88.2");
});
