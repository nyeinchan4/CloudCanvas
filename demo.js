export const demo=[
{name:'application.yml',src:`AWSTemplateFormatVersion: '2010-09-09'
Transform: AWS::Serverless-2016-10-31
Parameters:
  Environment:
    Type: String
    Default: dev
Conditions:
  IsProd: !Equals [!Ref Environment, prod]
Mappings:
  Capacity:
    dev: {Memory: 128}
    prod: {Memory: 512}
Globals:
  Function:
    Runtime: python3.12
    Timeout: 15
Resources:
  Storage:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example.org/storage.yml
  Processor:
    Type: AWS::Serverless::Function
    Properties:
      Handler: index.handler
      MemorySize: !FindInMap [Capacity, !Ref Environment, Memory]
      InlineCode: |
        def handler(event, context):
            return {"statusCode": 200, "body": "Ready"}
      Environment:
        Variables:
          BUCKET: !GetAtt Storage.Outputs.BucketName
          TOPIC: !ImportValue DemoTopic
      Events:
        Status:
          Type: Api
          Properties:
            Path: /status
            Method: get
Outputs:
  FunctionArn:
    Value: !GetAtt Processor.Arn`},
{name:'storage.yml',src:`Resources:
  Documents:
    Type: AWS::S3::Bucket
Outputs:
  BucketName:
    Value: !Ref Documents`},
{name:'notifications.yml',src:`Resources:
  EventsTopic:
    Type: AWS::SNS::Topic
Outputs:
  TopicArn:
    Value: !Ref EventsTopic
    Export:
      Name: DemoTopic`}]
